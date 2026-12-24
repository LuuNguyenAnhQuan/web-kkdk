using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;

// Điểm mia đi đo về và nét vẽ nối trên web. Toạ độ lưu bằng mét VN-2000, mỗi điểm là [Đông, Bắc].
// Nét vẽ loại "thua" chờ duyệt chỉ nằm ở map_drawings. Duyệt rồi mới thêm vào bảng parcels.
sealed partial class Api
{
    const int MaxDrawingPoints = 1000, MaxSurveyPoints = 50000;

    static bool IsEast(double v) => v is > 200_000 and < 900_000;
    static bool IsNorth(double v) => v is > 900_000 and < 2_700_000;

    // ---- Phun điểm nối vẽ ----

    // Mỗi lần phun điểm tạo một bản sao của tờ trống mẫu (ban-do-trong.dgn trong thư mục dữ liệu). Khoá tờ là KD-1, KD-2...
    // Chưa có tờ mẫu thì dgn_name rỗng và web dùng nền trống.
    object NewArea(Db db, Dictionary<string, object?> u, JsonElement b)
    {
        var name = Text(Get(b, "name"), "Tên file điểm", 100);
        var blank = Path.Combine(mapDir, "..", "ban-do-trong.dgn");
        string dgnName = "", dgnFile = "", sha = "";
        if (File.Exists(blank))
        {
            dgnName = name + ".dgn"; dgnFile = Guid.NewGuid().ToString("N") + ".dgn";
            File.Copy(blank, Path.Combine(mapDir, dgnFile));
            using var s = File.OpenRead(blank);
            sha = Convert.ToHexStringLower(SHA256.HashData(s));
        }
        db.Begin();
        int no = 1 + Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(TRY_CAST(SUBSTRING(sheet,4,40) AS int)),0) FROM map_files WITH(UPDLOCK,HOLDLOCK) WHERE sheet LIKE 'KD-%'"));
        var sheet = $"KD-{no}";
        db.Exec("INSERT INTO map_files(sheet,ma_xa,label_level,dgn_name,gtp_name,dgn_file,gtp_file,sha256,uploaded_by,uploaded_at,ten_xa,tinh) VALUES(@p0,'KD',0,@p4,'',@p5,'',@p6,@p1,@p2,@p3,N'Phun điểm nối vẽ')", sheet, Id(u), Now(), name, dgnName, dgnFile, sha);
        Audit(db, Id(u), "area_add", $"{sheet}: {name}");
        db.Commit();
        return new { sheet };
    }

    // ---- Điểm mia ----

    // Danh sách file điểm của tờ, không kèm điểm để tải nhanh.
    object Surveys(Db db, string sheet) => new
    {
        surveys = db.Rows("SELECT s.id,s.name,s.point_count,s.created_at,u.username AS created_user FROM survey_points s JOIN users u ON u.id=s.created_by WHERE s.sheet=@p0 AND s.hidden=0 ORDER BY s.id", sheet)
    };

    object Survey(Db db, int id)
    {
        var row = db.Row("SELECT id,name,data FROM survey_points WHERE id=@p0 AND hidden=0", id) ?? throw new ApiError(404, "File điểm này đã bị gỡ.");
        return new { id, name = row["name"], points = JsonSerializer.Deserialize<JsonElement>(S(row, "data")) };
    }

    object SaveSurvey(Db db, Dictionary<string, object?> u, string sheet, JsonElement b)
    {
        var name = Text(Get(b, "name"), "Tên file", 200);
        var list = Get(b, "points");
        if (list.ValueKind != JsonValueKind.Array || list.GetArrayLength() is < 1 or > MaxSurveyPoints) throw Bad($"File điểm phải có từ 1 đến {MaxSurveyPoints} điểm.");
        var points = list.EnumerateArray().Select(p =>
        {
            double east = Finite(Get(p, "east")), north = Finite(Get(p, "north"));
            if (!IsEast(east) || !IsNorth(north)) throw Bad("Có điểm nằm ngoài vùng toạ độ VN-2000.");
            return new
            {
                name = Text(Get(p, "name"), "Tên điểm", 200, false), code = Text(Get(p, "code"), "Mã điểm", 200, false),
                north, east, height = Null(Get(p, "height")) ? (double?)null : Finite(Get(p, "height"))
            };
        }).ToArray();
        var data = JsonSerializer.Serialize(points);

        db.Begin(); NeedMap(db, sheet);
        // Nạp lại đúng file cũ thì dùng luôn bản đã lưu. Trùng tên khác nội dung thì giữ cả hai.
        var old = db.Rows("SELECT id,name,data FROM survey_points WITH(UPDLOCK,HOLDLOCK) WHERE sheet=@p0 AND hidden=0", sheet);
        if (old.FirstOrDefault(x => S(x, "data") == data) is { } same) return new { id = Id(same), name = same["name"], existed = true };
        var unique = name;
        for (int i = 2; old.Any(x => S(x, "name") == unique); i++) unique = $"{name} ({i})";
        int id = (int)db.Scalar("INSERT INTO survey_points(sheet,name,point_count,data,created_by,created_at) OUTPUT inserted.id VALUES(@p0,@p1,@p2,@p3,@p4,@p5)", sheet, unique, points.Length, data, Id(u), Now())!;
        Audit(db, Id(u), "survey_add", $"{sheet}: {unique}, {points.Length} điểm");
        db.Commit();
        return new { id, name = unique, existed = false };
    }

    // Gỡ file điểm (xoá mềm). Chỉ người nạp hoặc người duyệt.
    object DeleteSurvey(Db db, Dictionary<string, object?> u, int id)
    {
        db.Begin();
        var row = db.Row("SELECT sheet,name,created_by FROM survey_points WITH(UPDLOCK) WHERE id=@p0 AND hidden=0", id) ?? throw new ApiError(404, "File điểm này đã bị gỡ.");
        if (!IsReviewer(u) && (int)row["created_by"]! != Id(u)) throw new ApiError(403, "Chỉ người nạp hoặc Đội trưởng, Admin gỡ được file điểm này.");
        db.Exec("UPDATE survey_points SET hidden=1 WHERE id=@p0", id);
        Audit(db, Id(u), "survey_delete", $"{S(row, "sheet")}: {S(row, "name")}");
        db.Commit();
        return new { ok = true };
    }

    // ---- Nét vẽ ----

    static List<Dictionary<string, object?>> Drawings(Db db, string sheet) => db.Rows(
        @"SELECT d.*,u.username AS created_user,v.username AS reviewed_user FROM map_drawings d
          JOIN users u ON u.id=d.created_by LEFT JOIN users v ON v.id=d.reviewed_by WHERE d.sheet=@p0 ORDER BY d.id", sheet);

    static double[][] DrawingPoints(Dictionary<string, object?> r) => JsonSerializer.Deserialize<double[][]>(S(r, "data"))!;

    // Số thửa đã giữ chỗ bởi nét vẽ chưa huỷ.
    static HashSet<string> DrawnNos(Db db, string sheet) => db.Rows("SELECT parcel_no FROM map_drawings WHERE sheet=@p0 AND kind='thua' AND status<>'huy'", sheet).Select(r => S(r, "parcel_no")).ToHashSet();

    static void NeedMap(Db db, string sheet)
    {
        if (db.Scalar("SELECT TOP(1) 1 FROM map_files WHERE sheet=@p0 AND deleted=0", sheet) == null) throw new ApiError(409, "Tờ bản đồ chưa lưu trên máy chủ.");
    }

    // Đội trưởng, Admin thấy tất cả. Nhân viên thấy nét đã duyệt và nét của mình.
    object VisibleDrawings(Db db, Dictionary<string, object?> u, string sheet) => new
    {
        drawings = Drawings(db, sheet).Where(r => (int)r["hidden"]! == 0 && (IsReviewer(u) || S(r, "status") == "duyet" || (int)r["created_by"]! == Id(u))).Select(r => new
        {
            id = Id(r), kind = r["kind"], status = r["status"], parcel_no = r["parcel_no"], land_use = r["land_use"], note = r["note"], area = r["area"],
            points = DrawingPoints(r), created_user = r["created_user"], created_at = r["created_at"], reviewed_user = r["reviewed_user"], reviewed_at = r["reviewed_at"]
        }).ToArray()
    };

    // Khoảng cách từ p tới đoạn ab.
    static double SegmentDistance(double[] p, double[] a, double[] b)
    {
        double dx = b[0] - a[0], dy = b[1] - a[1], len = dx * dx + dy * dy;
        double t = len == 0 ? 0 : Math.Clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len, 0, 1);
        return Math.Sqrt(Math.Pow(p[0] - a[0] - t * dx, 2) + Math.Pow(p[1] - a[1] - t * dy, 2));
    }

    // Ranh hợp lệ: các cạnh không cắt nhau, không đỉnh nào nằm trên cạnh khác (dung sai 1 mm).
    static bool SimpleRing(double[][] r)
    {
        int n = r.Length;
        static double Side(double[] a, double[] b, double[] p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        for (int i = 0; i < n; i++)
        {
            double[] a = r[i], b = r[(i + 1) % n];
            for (int k = 0; k < n; k++) if (k != i && k != (i + 1) % n && SegmentDistance(r[k], a, b) < 0.001) return false;
            for (int j = i + 2; j < n; j++)
            {
                if (i == 0 && j == n - 1) continue; // cạnh đầu và cạnh cuối chung đỉnh
                double[] c = r[j], d = r[(j + 1) % n];
                if (Side(a, b, c) * Side(a, b, d) < 0 && Side(c, d, a) * Side(c, d, b) < 0) return false;
            }
        }
        return true;
    }

    // Số này có dùng cho thửa mới được không. except: chính nét đang duyệt.
    static bool NumberTaken(Db db, string sheet, string no, int except = 0)
    {
        if (db.Scalar("SELECT TOP(1) 1 FROM map_drawings WHERE sheet=@p0 AND kind='thua' AND status<>'huy' AND parcel_no=@p1 AND id<>@p2", sheet, no, except) != null) return true;
        if (Parcel(db, sheet, no, true) is not { } row) return false;
        // removed=1 là số đã trả lại sau khi huỷ, dùng lại được nếu dòng cũ không có dữ liệu.
        return (int)row["removed"]! != 1 || ChangedNos(db, sheet).Contains(no) || HasOwnerData(row);
    }

    static bool HasOwnerData(Dictionary<string, object?> parcel) => new[] { "owner_name", "owner_id", "owner_address", "phone", "reg_type" }.Any(f => !string.IsNullOrWhiteSpace(S(parcel, f)));

    static string NextNumber(Db db, string sheet, JsonElement maxOnMap)
    {
        int max = Math.Max(Null(maxOnMap) ? 0 : (int)Math.Clamp(Finite(maxOnMap), 0, 999999),
            Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(TRY_CAST(parcel_no AS int)),0) FROM parcels WHERE sheet=@p0", sheet)));
        max = Math.Max(max, Convert.ToInt32(db.Scalar("SELECT COALESCE(MAX(TRY_CAST(t.so_thua AS int)),0) FROM gtp_thua t JOIN gtp_sheets s ON s.id=t.sheet_id WHERE s.sheet=@p0", sheet)));
        foreach (var no in DrawnNos(db, sheet).Concat(Changes(db, sheet).SelectMany(x => Touch(Data(x))))) max = Math.Max(max, int.Parse(no));
        return max >= 999999 ? throw Bad("Đã hết số thửa có thể cấp.") : (max + 1).ToString();
    }

    object SaveDrawing(Db db, Dictionary<string, object?> u, string sheet, JsonElement b)
    {
        var kind = CoalesceString(Get(b, "kind"));
        if (kind is not ("thua" or "net")) throw Bad("Loại nét vẽ không hợp lệ.");
        var parcel = kind == "thua";
        var list = Get(b, "points");
        if (list.ValueKind != JsonValueKind.Array || list.GetArrayLength() < (parcel ? 3 : 2) || list.GetArrayLength() > MaxDrawingPoints)
            throw Bad(parcel ? $"Thửa phải có từ 3 đến {MaxDrawingPoints} đỉnh." : $"Nét vẽ phải có từ 2 đến {MaxDrawingPoints} điểm.");
        var points = list.EnumerateArray().Select(p => p.ValueKind == JsonValueKind.Array && p.GetArrayLength() == 2 ? new[] { Finite(p[0]), Finite(p[1]) } : throw Bad("Điểm không hợp lệ.")).ToArray();
        if (points.Any(p => !IsEast(p[0]) || !IsNorth(p[1]))) throw Bad("Có điểm nằm ngoài vùng toạ độ VN-2000.");
        if (points.Zip(points.Skip(1)).Any(x => SegmentDistance(x.First, x.Second, x.Second) < 0.001)) throw Bad("Có hai điểm liền nhau trùng nhau.");
        double? area = null;
        if (parcel)
        {
            if (!SimpleRing(points)) throw Bad("Ranh thửa tự cắt hoặc tự chạm. Kiểm tra lại thứ tự nối điểm.");
            area = Math.Round(RingArea(points), 2);
            if (area < 0.1) throw Bad("Thửa quá nhỏ.");
        }
        var use = parcel ? Text(Get(b, "land_use"), "Loại đất", 60, false) : "";
        if (use.Length > 0 && !use.Split('+').All(land.ContainsKey)) throw Bad("Loại đất không có trong danh mục.");
        var note = Text(Get(b, "note"), "Ghi chú", 200, false);
        var asked = parcel ? Text(CoalesceString(Get(b, "parcel_no")), "Số thửa", 6, false) : "";

        db.Begin(); LockSheet(db, sheet); NeedMap(db, sheet);
        var no = "";
        if (parcel && asked.Length == 0) no = NextNumber(db, sheet, Get(b, "max_no"));
        else if (parcel)
        {
            no = int.Parse(ParcelNo(asked)).ToString();
            if (no == "0") throw Bad("Số thửa phải lớn hơn 0.");
            if (NumberTaken(db, sheet, no)) throw new ApiError(409, $"Số thửa {no} đã có trên tờ này. Nhập số khác hoặc để trống để web tự cấp.");
        }
        int id = (int)db.Scalar("INSERT INTO map_drawings(sheet,kind,status,parcel_no,land_use,note,area,data,created_by,created_at) OUTPUT inserted.id VALUES(@p0,@p1,'cho',@p2,@p3,@p4,@p5,@p6,@p7,@p8)",
            sheet, kind, no, use, note, area, JsonSerializer.Serialize(points), Id(u), Now())!;
        Audit(db, Id(u), "drawing_add", $"{sheet}: {DrawingName(kind, no, id)}");
        db.Commit();
        return new { id, parcel_no = no, area };
    }

    static string DrawingName(string kind, string no, int id) => kind == "thua" ? $"thửa mới {no}" : $"nét vẽ {id}";

    object ReviewDrawing(Db db, Dictionary<string, object?> u, int id, bool approve)
    {
        var sheet = db.Scalar("SELECT sheet FROM map_drawings WHERE id=@p0", id) as string ?? throw new ApiError(404, "Không thấy nét vẽ.");
        db.Begin(); LockSheet(db, sheet);
        var row = db.Row("SELECT * FROM map_drawings WHERE id=@p0", id)!;
        string status = S(row, "status"), no = S(row, "parcel_no"), use = S(row, "land_use");
        var parcel = S(row, "kind") == "thua";
        if (approve)
        {
            if (!IsReviewer(u)) throw new ApiError(403, "Không có quyền duyệt nét vẽ.");
            if (status != "cho") throw new ApiError(409, "Nét vẽ này không còn chờ duyệt.");
            if (parcel) AddDrawnParcel(db, u, sheet, id, no, use, (double)row["area"]!);
        }
        else
        {
            if (!IsReviewer(u) && !(status == "cho" && (int)row["created_by"]! == Id(u))) throw new ApiError(403, "Không có quyền huỷ nét vẽ.");
            if (status == "huy") throw new ApiError(409, "Nét vẽ này đã huỷ.");
            if (parcel && status == "duyet") RemoveDrawnParcel(db, u, sheet, no, use);
        }
        db.Exec("UPDATE map_drawings SET status=@p0,reviewed_by=@p1,reviewed_at=@p2 WHERE id=@p3", approve ? "duyet" : "huy", Id(u), Now(), id);
        Audit(db, Id(u), approve ? "drawing_approve" : "drawing_cancel", $"{sheet}: {DrawingName(S(row, "kind"), no, id)}");
        db.Commit();
        return new { ok = true };
    }

    static void AddDrawnParcel(Db db, Dictionary<string, object?> u, string sheet, int drawing, string no, string use, double area)
    {
        if (NumberTaken(db, sheet, no, drawing)) throw new ApiError(409, $"Số thửa {no} vừa được dùng cho thửa khác. Huỷ nét này rồi vẽ lại với số khác.");
        if (Parcel(db, sheet, no, true) == null) db.Exec("INSERT INTO parcels(sheet,parcel_no) VALUES(@p0,@p1)", sheet, no);
        db.Exec("UPDATE parcels SET land_use=@p0,area=@p1,removed=0,status='chua',review_note='',published=NULL,declared_by=NULL,version=version+1 WHERE sheet=@p2 AND parcel_no=@p3", use, area, sheet, no);
        History(db, Id(Parcel(db, sheet, no)!), "bd", null, $"Thửa mới vẽ từ điểm đo, {S(u, "display_name")} duyệt", Id(u), Now(), "bd");
    }

    // Huỷ thửa mới đã duyệt: chỉ khi chưa ai kê khai, chưa tách, gộp.
    static void RemoveDrawnParcel(Db db, Dictionary<string, object?> u, string sheet, string no, string use)
    {
        var row = Parcel(db, sheet, no, true)!;
        if ((int)row["removed"]! == 2) throw new ApiError(409, "Thửa này đã bị xoá. Khôi phục thửa trước khi huỷ nét vẽ.");
        if (ChangedNos(db, sheet).Contains(no)) throw new ApiError(409, "Thửa này đã tách hoặc gộp. Huỷ biến động đó trước.");
        if (S(row, "status") != "chua" || HasOwnerData(row) || S(row, "land_use") != use) throw new ApiError(409, "Thửa này đã có dữ liệu kê khai nên không huỷ được.");
        db.Exec("UPDATE parcels SET removed=1,version=version+1 WHERE id=@p0", Id(row));
        History(db, Id(row), "bd", null, $"Huỷ thửa mới, bởi {S(u, "display_name")}", Id(u), Now(), "bd");
    }

    // Trả (true, kết quả) nếu đường dẫn thuộc phần này.
    async Task<(bool, object?)> DrawingApi(Db db, HttpContext c, string p)
    {
        var m = c.Request.Method;
        if (m == "POST" && p == "/api/areas") return (true, NewArea(db, User(db, c), await Body(c)));
        if (m == "GET" && p is "/api/surveys" or "/api/drawings")
        {
            var u = User(db, c); var sheet = Sheet(c.Request.Query["sheet"].FirstOrDefault());
            return (true, p == "/api/surveys" ? Surveys(db, sheet) : VisibleDrawings(db, u, sheet));
        }
        var one = Regex.Match(p, @"\A/api/(surveys|drawings)/id/([0-9]+)(?:/(approve|cancel))?\z");
        if (one.Success && int.TryParse(one.Groups[2].Value, out var id))
        {
            var u = User(db, c);
            switch (m, one.Groups[1].Value, one.Groups[3].Value)
            {
                case ("GET", "surveys", ""): return (true, Survey(db, id));
                case ("DELETE", "surveys", ""): return (true, DeleteSurvey(db, u, id));
                case ("POST", "drawings", "approve"): return (true, ReviewDrawing(db, u, id, true));
                case ("POST", "drawings", "cancel"): return (true, ReviewDrawing(db, u, id, false));
                case ("DELETE", "drawings", ""):
                    User(db, c, "admin", "kiem");
                    if (db.Exec("UPDATE map_drawings SET hidden=1 WHERE id=@p0 AND status='huy' AND hidden=0", id) == 0) throw new ApiError(409, "Chỉ xoá được nét vẽ đã huỷ.");
                    return (true, new { deleted = 1 });
            }
        }
        var add = Regex.Match(p, @"\A/api/(surveys|drawings)/([^/]+)\z");
        if (m == "POST" && add.Success)
        {
            var u = User(db, c); var sheet = Sheet(Uri.UnescapeDataString(add.Groups[2].Value));
            var result = add.Groups[1].Value == "surveys" ? SaveSurvey(db, u, sheet, await Body(c, 8 * 1024 * 1024)) : SaveDrawing(db, u, sheet, await Body(c, 256 * 1024));
            c.Response.StatusCode = 201;
            return (true, result);
        }
        return (false, null);
    }
}
