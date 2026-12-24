using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Features;

// Nối vẽ bản đồ: mỗi lần nạp bộ CSV + HTML đi đo về là một bản đo (field_jobs), nét vẽ lưu ngay trong dòng đó.
// Kho riêng của nhân viên giữ 7 ngày; của đội trưởng và Admin giữ không thời hạn. Kho xã cũng không thời hạn, xã nào thuộc ai nằm ở field_leaders.
// File DGN không lưu: trình duyệt dựng từ điểm đo và nét vẽ lúc tải về, nên luôn khớp bản mới nhất.
sealed partial class Api
{
    const int KeepDays = 7;
    const long KeepMs = KeepDays * 86_400_000L, FieldFileLimit = 20 * 1024 * 1024;
    const long CommuneLimit = 5L * 1024 * 1024 * 1024;
    static readonly int[] WarnPercents = [80, 90, 100];

    const string FieldSelect = @"SELECT j.id,j.user_id,j.tinh,j.xa,j.day,j.seq,j.serial,j.bytes,j.version,j.parcel_count,j.area,j.created_at,j.updated_at,
        u.username,u.display_name,CASE WHEN l.user_id IS NULL THEN 0 ELSE 1 END AS leads,
        (SELECT STRING_AGG(x.display_name,'|') WITHIN GROUP (ORDER BY x.id) FROM field_leaders f JOIN users x ON x.id=f.user_id WHERE f.tinh=j.tinh AND f.xa=j.xa AND x.role='kiem' AND x.active=1) AS leader_names
        FROM field_jobs j JOIN users u ON u.id=j.user_id LEFT JOIN field_leaders l ON l.user_id=@p0 AND l.tinh=j.tinh AND l.xa=j.xa WHERE j.deleted=0 ";

    static bool KeepsForever(Dictionary<string, object?> u) => S(u, "role") != "nhap";
    static bool InOwnStore(Dictionary<string, object?> job, Dictionary<string, object?> u)
        => (int)job["user_id"]! == Id(u) && (KeepsForever(u) || (long)job["created_at"]! > Now() - KeepMs);
    static bool InCommuneStore(Dictionary<string, object?> job, Dictionary<string, object?> u)
        => S(u, "role") == "admin" || (S(u, "role") == "kiem" && (int)job["leads"]! == 1);

    static object FieldView(Dictionary<string, object?> j, Dictionary<string, object?> u) => new
    {
        id = Id(j), tinh = j["tinh"], xa = j["xa"], day = j["day"], seq = j["seq"], serial = j["serial"], bytes = j["bytes"], version = j["version"],
        parcel_count = j["parcel_count"], area = j["area"], created_at = j["created_at"], updated_at = j["updated_at"], username = j["username"], user_name = j["display_name"],
        leaders = (j["leader_names"] as string)?.Split('|') ?? [], // đội trưởng nhận xã, dùng đặt tên ZIP kho xã
        mine = InOwnStore(j, u), commune = InCommuneStore(j, u), days_left = (int)Math.Ceiling(((long)j["created_at"]! + KeepMs - Now()) / 86_400_000.0),
    };

    // Bản đo mà người này được mở. Không thấy và không được xem trả lời như nhau.
    static Dictionary<string, object?> FieldJob(Db db, Dictionary<string, object?> u, int id)
        => db.Row(FieldSelect + "AND j.id=@p1", Id(u), id) is { } j && (InOwnStore(j, u) || InCommuneStore(j, u)) ? j : throw new ApiError(404, "Bản đo này không có trong kho của anh chị.");

    static object FieldStore(Db db, Dictionary<string, object?> u) => new
    {
        limit = CommuneLimit, keep_days = KeepsForever(u) ? 0 : KeepDays, // 0: không thời hạn
        jobs = db.Rows(FieldSelect + "AND (@p1=1 OR l.user_id IS NOT NULL OR (j.user_id=@p0 AND j.created_at>@p2)) ORDER BY j.day DESC,j.id DESC", Id(u), S(u, "role") == "admin" ? 1 : 0, KeepsForever(u) ? 0L : Now() - KeepMs)
            .Where(j => InOwnStore(j, u) || InCommuneStore(j, u)).Select(j => FieldView(j, u)).ToArray(),
        communes = db.Rows("SELECT tinh,xa FROM field_leaders WHERE user_id=@p0 ORDER BY tinh,xa", Id(u)),
    };

    static string Commune(JsonElement b, string key) => Commune(CoalesceString(Get(b, key)), key);
    static string Commune(string value, string key)
    {
        var tinh = key == "tinh";
        var v = Text(value, tinh ? "Tỉnh" : "Xã", 100);
        return Regex.IsMatch(v, tinh ? @"\A(Tỉnh|Thành phố) \S" : @"\A(Xã|Phường|Đặc khu) \S") ? v : throw Bad(tinh ? "Tỉnh không hợp lệ." : "Xã không hợp lệ.");
    }

    async Task<object> NewFieldJob(Db db, HttpContext c, Dictionary<string, object?> u)
    {
        const long total = 2 * FieldFileLimit + 65536;
        if (c.Request.ContentLength > total) throw new ApiError(413, "File quá lớn (tối đa 20 MB mỗi file).");
        if (!c.Request.HasFormContentType) throw Bad("Thiếu file CSV và HTML.");
        if (c.Features.Get<IHttpMaxRequestBodySizeFeature>() is { IsReadOnly: false } size) size.MaxRequestBodySize = total;
        var form = await c.Request.ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = FieldFileLimit }, c.RequestAborted);
        string tinh = Commune(form["tinh"].ToString(), "tinh"), xa = Commune(form["xa"].ToString(), "xa"), day = form["day"].ToString(), serial = form["serial"].ToString();
        if (!DateTime.TryParseExact(day, "yyyyMMdd", null, System.Globalization.DateTimeStyles.None, out var date) || date.Year < 2000 || date > DateTime.UtcNow.AddDays(1)) throw Bad("Ngày đo không hợp lệ.");
        if (!Regex.IsMatch(serial, @"\A[A-Za-z0-9-]{4,30}\z")) throw Bad("Không đọc được số seri máy trong file HTML.");
        var csv = form.Files["csv"] ?? throw Bad("Thiếu file CSV.");
        var html = form.Files["html"] ?? throw Bad("Thiếu file HTML.");
        if (csv.Length == 0 || html.Length == 0) throw Bad("File CSV hoặc HTML trống.");
        using (var reader = new StreamReader(html.OpenReadStream()))
            if (!(await reader.ReadToEndAsync(c.RequestAborted)).Contains(serial, StringComparison.Ordinal)) throw Bad("Số seri máy không có trong file HTML.");

        async Task<string> Store(IFormFile file, string ext)
        {
            var name = Guid.NewGuid().ToString("N") + ext;
            using var output = File.Create(Path.Combine(fieldDir, name));
            await file.CopyToAsync(output, c.RequestAborted);
            return name;
        }
        Directory.CreateDirectory(fieldDir);
        string csvFile = await Store(csv, ".csv"), htmlFile = await Store(html, ".html");
        long bytes = csv.Length + html.Length;

        db.Begin();
        // Cùng người, cùng ngày đo nạp nhiều lần thì đánh số 1, 2, 3 để tên file không trùng.
        int seq = 1 + Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(seq),0) FROM field_jobs WITH(UPDLOCK,HOLDLOCK) WHERE user_id=@p0 AND day=@p1", Id(u), day));
        long used = Convert.ToInt64(db.Scalar("SELECT COALESCE(SUM(bytes),0) FROM field_jobs WHERE tinh=@p0 AND xa=@p1 AND deleted=0", tinh, xa));
        int id = (int)db.Scalar("INSERT INTO field_jobs(user_id,tinh,xa,day,seq,serial,csv_file,html_file,bytes,created_at,updated_at) OUTPUT inserted.id VALUES(@p0,@p1,@p2,@p3,@p4,@p5,@p6,@p7,@p8,@p9,@p9)",
            Id(u), tinh, xa, day, seq, serial, csvFile, htmlFile, bytes, Now())!;
        WarnCommune(db, tinh, xa, used, used + bytes);
        Audit(db, Id(u), "field_add", $"{xa}: {day}_{S(u, "username")}, máy {serial}");
        db.Commit();
        c.Response.StatusCode = 201;
        return FieldView(db.Row(FieldSelect + "AND j.id=@p1", Id(u), id)!, u);
    }

    // Kho vừa vượt 80, 90 hoặc 100 % thì báo các đội trưởng của xã và Admin.
    static void WarnCommune(Db db, string tinh, string xa, long before, long after)
    {
        int percent = WarnPercents.LastOrDefault(p => before < CommuneLimit / 100 * p && after >= CommuneLimit / 100 * p);
        if (percent == 0) return;
        var people = db.Rows("SELECT user_id FROM field_leaders WHERE tinh=@p0 AND xa=@p1 UNION SELECT id FROM users WHERE role='admin' AND active=1", tinh, xa);
        foreach (var x in people) Tell(db, (int)x["user_id"]!, $"Kho nối vẽ {xa} đã dùng {percent}% của 5 GB. Vào Nối vẽ, Kho xã để tải dữ liệu về máy.");
    }

    static object SaveFieldDrawing(Db db, Dictionary<string, object?> u, int id, JsonElement b)
    {
        var job = FieldJob(db, u, id);
        if (!InOwnStore(job, u)) throw new ApiError(403, "Chỉ người đo sửa được bản vẽ này. Nhân viên sửa được trong 7 ngày kể từ lúc nạp.");
        var drawing = Get(b, "drawing");
        if (drawing.ValueKind != JsonValueKind.Array) throw Bad("Bản vẽ không hợp lệ.");
        foreach (var item in drawing.EnumerateArray()) CheckFieldItem(item);
        double area = Finite(Get(b, "area")), count = Finite(Get(b, "parcel_count")), version = Finite(Get(b, "version"));
        if (area < 0 || count < 0 || count > 100_000 || count % 1 != 0) throw Bad("Diện tích hoặc số thửa không hợp lệ.");
        if (db.Exec("UPDATE field_jobs SET drawing=@p0,area=@p1,parcel_count=@p2,version=version+1,updated_at=@p3 WHERE id=@p4 AND version=@p5 AND deleted=0",
            drawing.GetRawText(), Math.Round(area, 2), (int)count, Now(), id, (int)version) == 0) throw new ApiError(409, "Bản vẽ này vừa được lưu ở cửa sổ khác. Mở lại để lấy bản mới nhất.");
        return new { version = (int)version + 1 };
    }

    static void CheckFieldItem(JsonElement item)
    {
        static bool Place(JsonElement p) => p.ValueKind == JsonValueKind.Array && p.GetArrayLength() == 2 && IsEast(Finite(p[0])) && IsNorth(Finite(p[1]));
        var kind = CoalesceString(Get(item, "k"));
        if (kind is "ranh" or "gt" or "th" or "nha")
        {
            var points = Get(item, "p");
            if (points.ValueKind != JsonValueKind.Array || points.GetArrayLength() is < 2 or > 5000 || !points.EnumerateArray().All(Place)) throw Bad("Có nét vẽ không hợp lệ.");
            return;
        }
        if (kind is not ("text" or "node") || !Place(Get(item, "at")) || Finite(Get(item, "h")) is not (> 0 and <= 20)) throw Bad("Có chữ hoặc nhãn không hợp lệ.");
        var lines = Get(item, "s");
        if (kind == "text") { Text(lines, "Ký hiệu nhà", 20); return; }
        if (lines.ValueKind != JsonValueKind.Array || lines.GetArrayLength() != 5) throw Bad("Nhãn quy chủ phải có 5 dòng.");
        Text(lines[0], "Loại đất", 60); Text(lines[1], "Tên chủ", 200); Text(lines[2], "Địa chỉ", 200, false); Text(lines[4], "Ghi chú", 200, false);
        if (Text(lines[3], "Số điện thoại", 20, false) is { Length: > 0 } phone && !Regex.IsMatch(phone, @"\A[0-9]{10}\z")) throw Bad("Số điện thoại phải đủ 10 số.");
    }

    // Bỏ khỏi kho: chỉ ẩn dòng, file trên máy chủ vẫn giữ.
    static object DeleteFieldJob(Db db, Dictionary<string, object?> u, int id)
    {
        var job = FieldJob(db, u, id);
        db.Exec("UPDATE field_jobs SET deleted=1 WHERE id=@p0", id);
        Audit(db, Id(u), "field_delete", $"{S(job, "xa")}: {S(job, "day")}_{S(job, "username")} ({job["seq"]})");
        return new { ok = true };
    }

    static object Leaders(Db db)
    {
        var communes = db.Rows("SELECT l.user_id,l.tinh,l.xa,(SELECT COALESCE(SUM(j.bytes),0) FROM field_jobs j WHERE j.tinh=l.tinh AND j.xa=l.xa AND j.deleted=0) AS bytes FROM field_leaders l ORDER BY l.tinh,l.xa");
        return new
        {
            leaders = db.Rows("SELECT id,display_name FROM users WHERE role='kiem' AND active=1 ORDER BY display_name").Select(x => new
            {
                id = Id(x), name = x["display_name"],
                communes = communes.Where(k => (int)k["user_id"]! == Id(x)).Select(k => new { tinh = k["tinh"], xa = k["xa"], bytes = k["bytes"] }).ToArray(),
            }).ToArray()
        };
    }

    static object SetLeader(Db db, Dictionary<string, object?> u, int leader, JsonElement b)
    {
        var list = Get(b, "communes");
        if (list.ValueKind != JsonValueKind.Array || list.GetArrayLength() > 200) throw Bad("Danh sách xã không hợp lệ.");
        var communes = list.EnumerateArray().Select(x => (tinh: Commune(x, "tinh"), xa: Commune(x, "xa"))).Distinct().ToArray();
        db.Begin();
        var name = db.Scalar("SELECT display_name FROM users WITH(UPDLOCK) WHERE id=@p0 AND role='kiem'", leader) as string ?? throw new ApiError(404, "Không có đội trưởng này.");
        db.Exec("DELETE FROM field_leaders WHERE user_id=@p0", leader);
        foreach (var (tinh, xa) in communes) db.Exec("INSERT INTO field_leaders(user_id,tinh,xa) VALUES(@p0,@p1,@p2)", leader, tinh, xa);
        Audit(db, Id(u), "field_leader", $"{name}: {string.Join(", ", communes.Select(x => x.xa))}");
        db.Commit();
        return new { ok = true };
    }

    static async Task SendFile(HttpContext c, string path)
    {
        if (!File.Exists(path)) throw new ApiError(404, "Không thấy file trên máy chủ.");
        c.Response.ContentType = "application/octet-stream";
        c.Response.ContentLength = new FileInfo(path).Length;
        await c.Response.SendFileAsync(path, c.RequestAborted);
    }

    // Tờ trống để ghi DGN: ưu tiên bản đồ trống của đơn vị (ban-do-trong.dgn), chưa có thì dùng to-noi-ve.dgn.
    string BlankSheet() => new[] { "ban-do-trong.dgn", "to-noi-ve.dgn" }.Select(n => Path.Combine(mapDir, "..", n)).FirstOrDefault(File.Exists)
        ?? throw new ApiError(404, "Máy chủ chưa có tờ bản đồ trống để xuất DGN.");

    readonly string fieldDir = Path.Combine(mapDir, "..", "noi-ve");

    // Trả (true, kết quả) nếu đường dẫn thuộc phần này. Kết quả null là đã gửi file.
    async Task<(bool, object?)> FieldApi(Db db, HttpContext c, string p)
    {
        if (!p.StartsWith("/api/field/", StringComparison.Ordinal)) return (false, null);
        var u = User(db, c); var m = c.Request.Method;
        if (p == "/api/field/jobs" && m == "GET") return (true, FieldStore(db, u));
        if (p == "/api/field/jobs" && m == "POST") return (true, await NewFieldJob(db, c, u));
        if (p == "/api/field/blank" && m == "GET") { await SendFile(c, BlankSheet()); return (true, null); }
        if (p == "/api/field/leaders" && m == "GET") { User(db, c, "admin"); return (true, Leaders(db)); }
        var one = Regex.Match(p, @"\A/api/field/(jobs|leaders)/([0-9]{1,9})(?:/(csv|html))?\z");
        if (one.Success)
        {
            int id = int.Parse(one.Groups[2].Value);
            switch (m, one.Groups[1].Value, one.Groups[3].Value)
            {
                case ("PUT", "leaders", ""): User(db, c, "admin"); return (true, SetLeader(db, u, id, await Body(c)));
                case ("GET", "jobs", ""):
                    var job = FieldJob(db, u, id);
                    return (true, new { job = FieldView(job, u), drawing = JsonSerializer.Deserialize<JsonElement>((string)db.Scalar("SELECT drawing FROM field_jobs WHERE id=@p0", id)!) });
                case ("PUT", "jobs", ""): return (true, SaveFieldDrawing(db, u, id, await Body(c, 8 * 1024 * 1024)));
                case ("DELETE", "jobs", ""): return (true, DeleteFieldJob(db, u, id));
                case ("GET", "jobs", "csv" or "html"):
                    FieldJob(db, u, id);
                    await SendFile(c, Path.Combine(fieldDir, (string)db.Scalar($"SELECT {one.Groups[3].Value}_file FROM field_jobs WHERE id=@p0", id)!));
                    return (true, null);
            }
        }
        throw new ApiError(404, "Không có API này.");
    }
}
