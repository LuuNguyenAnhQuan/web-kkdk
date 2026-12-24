using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

// Duyệt thửa, báo cáo tổng hợp, nhật ký, đặt lại mật khẩu và danh sách bản đồ đã nạp.
// Phục vụ giao diện mới (người nhập, người kiểm duyệt, quản trị).
sealed partial class Api
{
    static string FieldLabel(string field) => field == "review" ? "Duyệt" : field == "removed" ? "Xoá thửa" : labels.GetValueOrDefault(field, "Biến động");

    static string Time(object? ms) => ms is long v ? DateTimeOffset.FromUnixTimeMilliseconds(v).ToLocalTime().ToString("dd/MM/yyyy HH:mm:ss", CultureInfo.InvariantCulture) : "";

    // Ô CSV có dấu ngoặc kép. Ô bắt đầu bằng = + - @ được thêm dấu ' để Excel không chạy thành công thức.
    static string CsvCell(object? value)
    {
        var s = Convert.ToString(value, CultureInfo.InvariantCulture) ?? "";
        if (s.Length > 0 && "=+-@\t\r".Contains(s[0])) s = "'" + s;
        return "\"" + s.Replace("\"", "\"\"") + "\"";
    }

    static async Task SendCsv(HttpContext c, string fileName, IEnumerable<object?[]> rows)
    {
        var text = string.Join("\r\n", rows.Select(r => string.Join(",", r.Select(CsvCell))));
        var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(text)).ToArray(); // có BOM để Excel đọc đúng tiếng Việt
        c.Response.ContentType = "text/csv; charset=utf-8";
        c.Response.Headers.ContentDisposition = $"attachment; filename=\"{fileName}\"";
        c.Response.ContentLength = bytes.Length;
        await c.Response.Body.WriteAsync(bytes, c.RequestAborted);
    }

    // Người kiểm duyệt duyệt hoặc trả lại một thửa đang chờ duyệt. Trả lại thửa đã duyệt là mở lại để sửa.
    object ReviewParcel(Db db, Dictionary<string, object?> u, string sheet, string no, JsonElement b)
    {
        var decision = Text(Get(b, "decision"), "Quyết định", 10);
        if (decision is not ("duyet" or "tuchoi")) throw Bad("Quyết định chỉ là duyet hoặc tuchoi.");
        var note = Text(Get(b, "note"), "Lý do", 200, decision == "tuchoi");
        db.Begin();
        var row = Parcel(db, sheet, no, true) ?? throw new ApiError(404, "Không có thửa này.");
        var status = S(row, "status");
        bool reopen = status == "duyet" && decision == "tuchoi" && (int)row["removed"]! == 0;
        if (status != "da" && !reopen) throw new ApiError(409, "Chỉ duyệt hoặc trả lại thửa đang chờ duyệt.");
        var version = Get(b, "version");
        if (Null(version) || Num(version) != (int)row["version"]!) throw new ApiError(409, "Thửa này vừa được người khác sửa. Xem lại rồi duyệt.");
        long now = Now(); int uid = Id(u);
        // Duyệt: bản hiện tại thành bản công bố. Mở lại: giữ bản đã duyệt cho mọi người trong lúc sửa.
        var published = decision == "duyet" ? null : reopen ? Snapshot(row) : row["published"];
        db.Exec("UPDATE parcels SET status=@p0,review_note=@p1,reviewed_by=@p2,reviewed_at=@p3,version=version+1,published=@p5 WHERE id=@p4",
            decision, decision == "tuchoi" ? note : "", uid, now, Id(row), published);
        History(db, Id(row), "review", status, decision + (note.Length > 0 ? ": " + note : ""), uid, now, "duyet");
        // Báo cho người kê khai biết thửa bị trả lại và lý do.
        if (decision == "tuchoi" && row["declared_by"] is int declarer && declarer != uid)
            db.Exec("INSERT INTO notifications(user_id,sheet,parcel_no,message,created_at) VALUES(@p0,@p1,@p2,@p3,@p4)", declarer, sheet, no,
                $"{S(u, "display_name")} trả lại thửa {no}, tờ {sheet}. Lý do: {note}", now);
        Audit(db, uid, reopen ? "reopen_parcel" : "review_parcel", $"{sheet}/{no}: {decision}");
        db.Commit();
        return new { ok = true, status = decision };
    }

    // Duyệt các thửa người duyệt đang thấy (số thửa kèm version). Bỏ qua thửa vừa bị sửa.
    object ApproveAll(Db db, Dictionary<string, object?> u, string sheet, JsonElement b)
    {
        var seen = new Dictionary<string, double>();
        foreach (var item in ArrayRows(b, "items")) seen[CoalesceString(Get(item, "parcel_no"))] = Num(Get(item, "version"));
        db.Begin();
        var waiting = db.Rows("SELECT id,parcel_no,version FROM parcels WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0 AND status='da' AND removed=0", sheet);
        long now = Now(); int uid = Id(u), approved = 0, changed = 0;
        foreach (var row in waiting)
        {
            if (!seen.TryGetValue(S(row, "parcel_no"), out var version) || version != (int)row["version"]!) { changed++; continue; }
            approved++;
            db.Exec("UPDATE parcels SET status='duyet',review_note='',reviewed_by=@p0,reviewed_at=@p1,version=version+1,published=NULL WHERE id=@p2", uid, now, Id(row));
            History(db, Id(row), "review", "da", "duyet", uid, now, "duyet");
        }
        Audit(db, uid, "approve_all", $"{sheet}: {approved} thửa");
        db.Commit();
        return new { approved, changed };
    }

    // Tổng hợp việc của từng người nhập trong một tờ.
    List<Dictionary<string, object?>> UserSummary(Db db, string sheet) => db.Rows(
        @"SELECT u.username,u.display_name,COUNT(p.id) AS total,
            COALESCE(SUM(CASE WHEN p.status='da' THEN 1 ELSE 0 END),0) AS waiting,
            COALESCE(SUM(CASE WHEN p.status='duyet' THEN 1 ELSE 0 END),0) AS approved,
            COALESCE(SUM(CASE WHEN p.status='tuchoi' THEN 1 ELSE 0 END),0) AS returned,
            (SELECT MAX(h.at) FROM parcel_history h JOIN parcels q ON q.id=h.parcel_id WHERE h.user_id=u.id AND q.sheet=@p0 AND h.kind='sua') AS last_at
          FROM users u LEFT JOIN parcels p ON p.declared_by=u.id AND p.sheet=@p0 AND p.removed=0
          WHERE u.role='nhap' OR p.id IS NOT NULL GROUP BY u.id,u.username,u.display_name ORDER BY u.username", sheet);

    async Task<object> Report(Db db, HttpContext c, string sheet)
    {
        var users = UserSummary(db, sheet);
        var parcels = db.Rows("SELECT p.parcel_no,p.owner_name,p.land_use,p.area,p.status,p.review_note,d.username AS declared_user FROM parcels p LEFT JOIN users d ON d.id=p.declared_by WHERE p.sheet=@p0 AND p.removed=0 ORDER BY p.id", sheet);
        var counts = parcels.GroupBy(p => S(p, "status")).ToDictionary(g => g.Key, g => g.Count());
        if (c.Request.Query["format"] != "csv") return new { sheet, counts, users };
        var rows = new List<object?[]> { new object?[] { "Báo cáo tóm tắt kê khai tờ " + sheet }, new object?[] { "Tài khoản", "Họ tên", "Số thửa kê khai", "Chờ duyệt", "Đã duyệt", "Trả lại", "Lần kê khai cuối" } };
        rows.AddRange(users.Select(x => new object?[] { x["username"], x["display_name"], x["total"], x["waiting"], x["approved"], x["returned"], Time(x["last_at"]) }));
        rows.Add([]);
        rows.Add(["Thửa", "Chủ sử dụng", "Loại đất", "Diện tích (m²)", "Người kê khai", "Trạng thái", "Ghi chú"]);
        rows.AddRange(parcels.Select(p => new object?[] { p["parcel_no"], p["owner_name"], p["land_use"], p["area"], p["declared_user"], p["status"], p["review_note"] }));
        await SendCsv(c, $"bao_cao_{sheet}.csv", rows);
        return null!;
    }

    // Nhật ký kê khai của một tờ. mode=multi chỉ lấy thửa do từ 2 tài khoản trở lên sửa.
    async Task<object> ParcelLog(Db db, HttpContext c, Dictionary<string, object?> viewer, string sheet)
    {
        var mode = c.Request.Query["mode"] == "multi" ? "multi" : "all";
        var rows = db.Rows("SELECT p.parcel_no,h.field,h.kind," + HistoryNew + @",h.at,u.username,u.display_name
            FROM parcel_history h JOIN parcels p ON p.id=h.parcel_id JOIN users u ON u.id=h.user_id
            WHERE p.sheet=@p0 AND h.kind IN ('sua','duyet') AND h.field<>'removed' ORDER BY h.id", sheet, IsReviewer(viewer) ? 1 : 0, Id(viewer));
        if (mode == "multi")
        {
            var multi = rows.Where(r => S(r, "kind") == "sua").GroupBy(r => S(r, "parcel_no"))
                .Where(g => g.Select(r => S(r, "username")).Distinct().Count() >= 2).Select(g => g.Key).ToHashSet();
            rows = rows.Where(r => multi.Contains(S(r, "parcel_no"))).ToList();
        }
        // Các trường sửa trong một lần lưu có cùng thời điểm nên gom thành một dòng "Kê khai", kèm tên các trường.
        var log = rows.GroupBy(r => (S(r, "parcel_no"), S(r, "username"), S(r, "kind"), (long)r["at"]!)).Select(g =>
        {
            var r = g.First();
            bool edit = S(r, "kind") == "sua", approved = S(r, "new_value").StartsWith("duyet");
            return new
            {
                no = S(r, "parcel_no"), by = S(r, "display_name"), user = S(r, "username"), at = (long)r["at"]!,
                code = edit ? "khai" : approved ? "duyet" : "tuchoi",
                action = edit ? "Kê khai" : approved ? "Duyệt" : "Trả lại",
                note = !edit && S(r, "new_value").Contains(": ") ? S(r, "new_value")[(S(r, "new_value").IndexOf(": ", StringComparison.Ordinal) + 2)..] : "",
                fields = edit ? g.Select(x => labels.GetValueOrDefault(S(x, "field"), S(x, "field"))).ToArray() : []
            };
        }).ToArray();
        if (c.Request.Query["format"] != "csv") return new { sheet, mode, log };
        var csv = new List<object?[]> { new object?[] { "Thửa", "Người thực hiện", "Tài khoản", "Thao tác", "Thời gian", "Ghi chú" } };
        csv.AddRange(log.Select(x => new object?[] { x.no, x.by, x.user, x.action, Time(x.at), x.note }));
        await SendCsv(c, $"log_{mode}_{sheet}.csv", csv);
        return null!;
    }

    // Nhật ký thao tác toàn hệ thống (đăng nhập, tạo tài khoản, nạp bản đồ...). Chỉ quản trị.
    async Task<object> AuditLog(Db db, HttpContext c)
    {
        var user = Text(c.Request.Query["user"].ToString(), "Tài khoản", 64, false);
        if (!int.TryParse(c.Request.Query["limit"], out var limit) || limit < 1) limit = 200;
        limit = Math.Min(limit, 5000);
        var rows = db.Rows(@"SELECT TOP(@p0) a.at,a.action,a.detail,u.username,u.display_name
            FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE (@p1='' OR u.username=@p1) ORDER BY a.id DESC", limit, user);
        if (c.Request.Query["format"] != "csv") return new { audit = rows };
        var csv = new List<object?[]> { new object?[] { "Thời gian", "Tài khoản", "Họ tên", "Thao tác", "Chi tiết" } };
        csv.AddRange(rows.Select(r => new object?[] { Time(r["at"]), r["username"], r["display_name"], r["action"], r["detail"] }));
        await SendCsv(c, "nhat_ky_he_thong.csv", csv);
        return null!;
    }

    // Quản trị đặt lại mật khẩu cho một tài khoản, kể cả của chính mình. Đăng xuất mọi phiên của tài khoản đó.
    object ResetPassword(Db db, HttpContext c, Dictionary<string, object?> u, int id, JsonElement b)
    {
        var pw = Get(b, "password");
        db.Begin();
        var target = db.Row("SELECT username FROM users WITH(UPDLOCK) WHERE id=@p0", id) ?? throw new ApiError(404, "Không có tài khoản này.");
        if (pw.ValueKind != JsonValueKind.String || !PasswordRule.Ok(pw.GetString()!, S(target, "username"))) throw Bad(PasswordRule.Text);
        db.Exec("UPDATE users SET pass_hash=@p0,failed_count=0,locked_until=0 WHERE id=@p1", Password(pw.GetString()!), id);
        db.Exec("DELETE FROM sessions WHERE user_id=@p0 AND token_hash<>@p1", id, Hash(Token(c)!)); // giữ phiên đang thao tác
        Audit(db, Id(u), "reset_password", S(target, "username"));
        db.Commit();
        return new { ok = true };
    }

    // Người dùng tự đổi mật khẩu. Sai mật khẩu cũ cũng tính vào giới hạn khoá tài khoản. Đăng xuất các phiên khác.
    object ChangePassword(Db db, HttpContext c, Dictionary<string, object?> u, JsonElement b)
    {
        var old = Get(b, "old"); var pw = Get(b, "password");
        if (pw.ValueKind != JsonValueKind.String || !PasswordRule.Ok(pw.GetString()!, S(u, "username"))) throw Bad(PasswordRule.Text);
        db.Begin();
        var row = db.Row("SELECT pass_hash,locked_until FROM users WITH(UPDLOCK) WHERE id=@p0", Id(u))!;
        long now = Now();
        if ((long)row["locked_until"]! > now) throw new ApiError(429, "Tài khoản tạm khoá do nhập sai nhiều lần. Thử lại sau 15 phút.");
        if (old.ValueKind != JsonValueKind.String || !BCrypt.Net.BCrypt.Verify(Hash(old.GetString()!), S(row, "pass_hash")))
        {
            db.Exec("UPDATE users SET failed_count=failed_count+1, locked_until=CASE WHEN failed_count+1>=@p2 THEN @p0 ELSE 0 END WHERE id=@p1", now + LockMs, Id(u), LoginGuard.AccountLimit);
            db.Commit();
            throw Bad("Mật khẩu hiện tại không đúng.");
        }
        db.Exec("UPDATE users SET pass_hash=@p0,failed_count=0,locked_until=0 WHERE id=@p1", Password(pw.GetString()!), Id(u));
        db.Exec("DELETE FROM sessions WHERE user_id=@p0 AND token_hash<>@p1", Id(u), Hash(Token(c)!));
        Audit(db, Id(u), "change_password");
        db.Commit();
        return new { ok = true };
    }

    // Mọi lần nạp bản đồ, kể cả bản cũ và bản đã ẩn, kèm người nạp. Quản trị và người kiểm duyệt.
    object MapUploads(Db db) => new
    {
        uploads = db.Rows(@"SELECT m.id,m.sheet,m.ma_xa,m.ten_xa,m.tinh,m.dgn_name,m.gtp_name,m.sha256,m.uploaded_at,m.deleted,
                u.username AS uploaded_by,u.display_name AS uploaded_by_name,u.role AS uploaded_by_role
            FROM map_files m JOIN users u ON u.id=m.uploaded_by ORDER BY m.id DESC")
    };

    // Các API bổ sung. Trả (true, kết quả) nếu đã xử lý.
    async Task<(bool, object?)> Extra(Db db, HttpContext c, string p)
    {
        var m = c.Request.Method;
        static string Unescape(Group g) => Uri.UnescapeDataString(g.Value);

        var rp = Regex.Match(p, @"\A/api/users/([0-9]+)/reset-password\z");
        if (m == "POST" && rp.Success && int.TryParse(rp.Groups[1].Value, out var userId))
            return (true, ResetPassword(db, c, User(db, c, "admin"), userId, await Body(c)));

        // Danh bạ tên và vai trò để hiển thị người kê khai, người duyệt. Không có thông tin đăng nhập.
        if (m == "GET" && p == "/api/directory")
        {
            User(db, c);
            return (true, new { users = db.Rows("SELECT id,username,display_name,role,active FROM users ORDER BY id") });
        }

        if (m == "GET" && p == "/api/inbox") return (true, Inbox(db, User(db, c)));
        if (m == "POST" && p == "/api/inbox/read") { var me = User(db, c); return (true, ReadInbox(db, me, await Body(c))); }

        if (m == "GET" && p == "/api/audit") { User(db, c, "admin"); return (true, await AuditLog(db, c)); }
        if (m == "GET" && p == "/api/map-uploads") { User(db, c, "admin", "kiem"); return (true, MapUploads(db)); }

        var rv = Regex.Match(p, @"\A/api/parcels/([^/]+)/([^/]+)/review\z");
        if (m == "POST" && rv.Success)
        {
            var u = User(db, c, "admin", "kiem");
            return (true, ReviewParcel(db, u, Sheet(Unescape(rv.Groups[1])), ParcelNo(Unescape(rv.Groups[2])), await Body(c)));
        }

        var rs = Regex.Match(p, @"\A/api/parcels/([^/]+)/([^/]+)/restore\z");
        if (m == "POST" && rs.Success)
        {
            var u = User(db, c, "admin", "kiem");
            return (true, RestoreParcel(db, u, Sheet(Unescape(rs.Groups[1])), ParcelNo(Unescape(rs.Groups[2]))));
        }

        if (m == "POST" && p == "/api/password") { var u = User(db, c); return (true, ChangePassword(db, c, u, await Body(c))); }

        var sm = Regex.Match(p, @"\A/api/sheets/([^/]+)/(approve-all|report|log)\z");
        if (sm.Success)
        {
            var sheet = Sheet(Unescape(sm.Groups[1]));
            switch (m, sm.Groups[2].Value)
            {
                case ("POST", "approve-all"):
                    var approver = User(db, c, "admin", "kiem");
                    return (true, ApproveAll(db, approver, sheet, await Body(c, 2 * 1024 * 1024)));
                case ("GET", "report"): User(db, c, "admin", "kiem"); return (true, await Report(db, c, sheet));
                case ("GET", "log"): return (true, await ParcelLog(db, c, User(db, c), sheet));
            }
        }
        return (false, null);
    }
}
