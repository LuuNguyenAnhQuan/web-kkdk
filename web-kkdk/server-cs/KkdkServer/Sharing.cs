using System.Text.Json;

// Ai thấy gì: kê khai CHƯA duyệt chỉ người đã kê khai thửa đó và người duyệt (đội trưởng, admin) thấy.
// Tách, gộp chưa duyệt chỉ người tạo và người duyệt thấy. Người khác thấy bản đã công bố. Kèm hòm thư báo khi có người sửa lên phần của người trước.
sealed partial class Api
{
    static readonly string[] DraftFields = ["owner_name", "owner_id", "owner_address", "land_use", "phone", "reg_type"];

    // Dòng biến động cất bản chụp cả thửa (tên chủ, số định danh, điện thoại, kể cả đang chờ duyệt)
    // ở old_value để lưu vết. Bản chụp chỉ nằm trong CSDL, không API lịch sử nào trả ra.
    const string HistoryOld = "CASE WHEN h.kind='bd' AND h.field='bd' THEN NULL ELSE h.old_value END AS old_value";

    // Lý do trả lại chỉ người duyệt và người đã kê khai thửa đó đọc được, người khác chỉ thấy "tuchoi".
    // Câu truy vấn đặt parcel_history là h, parcels là p, @p1 là 1 nếu người xem được duyệt, @p2 là mã người xem.
    const string HistoryNew = @"CASE WHEN h.kind='duyet' AND h.new_value LIKE 'tuchoi:%' AND @p1=0 AND COALESCE(p.declared_by,0)<>@p2
        AND NOT EXISTS(SELECT 1 FROM parcel_history m WHERE m.parcel_id=p.id AND m.user_id=@p2 AND m.kind='sua') THEN 'tuchoi' ELSE h.new_value END AS new_value";

    static bool IsReviewer(Dictionary<string, object?> u) => S(u, "role") is "admin" or "kiem";

    static bool SeesDraft(Db db, Dictionary<string, object?> parcel, Dictionary<string, object?> u)
        => IsReviewer(u) || parcel["declared_by"] as int? == Id(u)
            || db.Scalar("SELECT TOP(1) 1 FROM parcel_history WHERE parcel_id=@p0 AND user_id=@p1 AND kind='sua'", Id(parcel), Id(u)) != null;

    // Chụp bản mọi người đang thấy, cất vào cột published trước khi nó bị sửa.
    static string Snapshot(Dictionary<string, object?> row) => JsonSerializer.Serialize(DraftFields.ToDictionary(f => f, f => S(row, f)));

    static Dictionary<string, object?> ForViewer(Db db, Dictionary<string, object?> row, Dictionary<string, object?> u)
    {
        if (S(row, "status") != "duyet" && row["published"] is string json && !SeesDraft(db, row, u))
        {
            foreach (var (field, value) in JsonSerializer.Deserialize<Dictionary<string, string>>(json)!) row[field] = value;
            row["review_note"] = "";
        }
        row.Remove("id"); row.Remove("published"); row.Remove("declared_by");
        return row;
    }

    // Tách, gộp đang chờ duyệt của người khác.
    static bool HiddenChange(Dictionary<string, object?> change, Dictionary<string, object?> u)
        => !IsReviewer(u) && S(change, "status") == "cho" && (int)change["created_by"]! != Id(u);

    List<Dictionary<string, object?>> VisibleParcels(Db db, Dictionary<string, object?> u, string sheet)
    {
        var rows = db.Rows(ParcelSelect + "WHERE p.sheet=@p0 ORDER BY p.id", sheet).Select(r => ForViewer(db, r, u)).ToList();
        // Đưa bảng thửa về như trước các biến động người xem chưa được thấy (mới nhất trước).
        foreach (var change in Changes(db, sheet).Where(x => HiddenChange(x, u)).Reverse())
        {
            var d = Data(change);
            var created = d.after.Select(x => x.no).Except(d.before.Select(x => x.no)).ToHashSet();
            rows.RemoveAll(r => created.Contains(S(r, "parcel_no")));
            foreach (var r in rows)
            {
                var no = S(r, "parcel_no");
                if (!d.before.Any(x => x.no == no)) continue;
                if (d.previousAreas != null && d.previousAreas.TryGetValue(no, out var area)) r["area"] = area;
                if ((int)r["removed"]! == 1) r["removed"] = 0;
            }
        }
        return rows;
    }

    // Người khác sửa lên thửa người trước đã kê khai: gửi thư cho người đó và các đội trưởng.
    static void Notify(Db db, Dictionary<string, object?> actor, Dictionary<string, object?> parcel, string what)
    {
        if (parcel["declared_by"] == null) return;
        // Người kê khai gần nhất, không tính người chỉ xoá, khôi phục hoặc duyệt thửa.
        var previous = db.Scalar("SELECT TOP(1) user_id FROM parcel_history WHERE parcel_id=@p0 AND kind='sua' AND field<>'removed' ORDER BY id DESC", Id(parcel)) as int?
            ?? (int)parcel["declared_by"]!;
        if (previous == Id(actor)) return;
        var name = db.Scalar("SELECT display_name FROM users WHERE id=@p0", previous) as string ?? "người khác";
        var sheet = S(parcel, "sheet"); var no = S(parcel, "parcel_no");
        var message = $"{S(actor, "display_name")} {what} thửa {no}, tờ {sheet}, do {name} kê khai trước đó.";
        db.Exec(@"INSERT INTO notifications(user_id,sheet,parcel_no,message,created_at)
            SELECT id,@p0,@p1,@p2,@p3 FROM users WHERE active=1 AND id<>@p4 AND (id=@p5 OR role='kiem')",
            sheet, no, message.Length > 500 ? message[..500] : message, Now(), Id(actor), previous);
    }

    // Hòm thư của chính người đang đăng nhập.
    object Inbox(Db db, Dictionary<string, object?> u) => new
    {
        unread = db.Scalar("SELECT COUNT(*) FROM notifications WHERE user_id=@p0 AND read_at IS NULL", Id(u)),
        items = db.Rows("SELECT TOP(50) id,sheet,parcel_no,message,created_at,read_at FROM notifications WHERE user_id=@p0 ORDER BY id DESC", Id(u))
    };

    // Đánh dấu đã đọc tới thư mới nhất người dùng đã thấy.
    object ReadInbox(Db db, Dictionary<string, object?> u, JsonElement b)
    {
        var upTo = Get(b, "upTo");
        if (upTo.ValueKind != JsonValueKind.Number || !upTo.TryGetInt32(out var id)) throw Bad("Thiếu mã thư.");
        db.Exec("UPDATE notifications SET read_at=@p0 WHERE user_id=@p1 AND read_at IS NULL AND id<=@p2", Now(), Id(u), id);
        return new { ok = true };
    }
}
