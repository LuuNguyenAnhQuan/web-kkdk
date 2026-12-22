using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http.Features;

// Bản đồ (DGN, GTP) do quản trị hoặc người kiểm nạp lên. Nạp lại cùng tờ tạo phiên bản mới, file cũ vẫn giữ.
sealed partial class Api
{
    const long MapFileLimit = 64 * 1024 * 1024;

    static string FileName(string name)
    {
        var n = Path.GetFileName(name.Replace('\\', '/'));
        return n.Length > 260 ? n[^260..] : n;
    }

    async Task<object> SaveMap(Db db, HttpContext c, Dictionary<string, object?> u, string sheet)
    {
        const long total = 2 * MapFileLimit + 65536;
        if (c.Request.ContentLength > total) throw new ApiError(413, "File bản đồ quá lớn (tối đa 64 MB mỗi file).");
        if (!c.Request.HasFormContentType) throw Bad("Thiếu file bản đồ.");
        var size = c.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (size is { IsReadOnly: false }) size.MaxRequestBodySize = total;
        var form = await c.Request.ReadFormAsync(new FormOptions { MultipartBodyLengthLimit = MapFileLimit }, c.RequestAborted);
        var maXa = Text(form["ma_xa"].ToString(), "Mã xã", 20, false);
        var tenXa = Text(form["ten_xa"].ToString(), "Tên xã", 100, false);
        var tinh = Text(form["tinh"].ToString(), "Tỉnh, thành phố", 100, false);
        if (!int.TryParse(form["label_level"], out var level) || level < 0 || level > 100000) throw Bad("Level nhãn không hợp lệ.");
        var dgn = form.Files["dgn"] ?? throw Bad("Thiếu file DGN.");
        var gtp = form.Files["gtp"];
        if (dgn.Length > MapFileLimit || gtp?.Length > MapFileLimit) throw new ApiError(413, "File bản đồ quá lớn (tối đa 64 MB mỗi file).");

        var head = new byte[8];
        using (var s = dgn.OpenReadStream())
            if (s.ReadAtLeast(head, 8, false) < 8 || Convert.ToHexString(head) != "D0CF11E0A1B11AE1") throw Bad("File không phải DGN V8.");

        async Task<string> Store(IFormFile file, string ext)
        {
            var name = Guid.NewGuid().ToString("N") + ext;
            var temp = Path.Combine(mapDir, name + ".tmp");
            using (var output = File.Create(temp)) await file.CopyToAsync(output, c.RequestAborted);
            File.Move(temp, Path.Combine(mapDir, name));
            return name;
        }
        var dgnFile = await Store(dgn, ".dgn");
        var gtpFile = gtp == null ? "" : await Store(gtp, ".gtp");
        string sha;
        using (var s = File.OpenRead(Path.Combine(mapDir, dgnFile))) sha = Convert.ToHexStringLower(SHA256.HashData(s));
        db.Exec("INSERT INTO map_files(sheet,ma_xa,label_level,dgn_name,gtp_name,dgn_file,gtp_file,sha256,uploaded_by,uploaded_at,ten_xa,tinh) VALUES(@p0,@p1,@p2,@p3,@p4,@p5,@p6,@p7,@p8,@p9,@p10,@p11)",
            sheet, maXa, level, FileName(dgn.FileName), gtp == null ? "" : FileName(gtp.FileName), dgnFile, gtpFile, sha, Id(u), Now(), tenXa, tinh);
        Audit(db, Id(u), "upload_map", $"{sheet}: {FileName(dgn.FileName)}");
        return new { ok = true, sheet, sha256 = sha };
    }

    // Xoá = ẩn khỏi danh sách; file và dữ liệu kê khai, lịch sử vẫn giữ. Nạp lại tờ sẽ hiện lại.
    object DeleteMap(Db db, Dictionary<string, object?> u, string sheet)
    {
        if (db.Exec("UPDATE map_files SET deleted=1 WHERE sheet=@p0 AND deleted=0", sheet) == 0) throw new ApiError(404, "Tờ này chưa được nạp bản đồ.");
        Audit(db, Id(u), "delete_map", sheet);
        return new { ok = true, sheet };
    }

    async Task SendMap(Db db, HttpContext c, string sheet, string kind)
    {
        var row = db.Row("SELECT TOP(1) dgn_file,gtp_file FROM map_files WHERE sheet=@p0 AND deleted=0 ORDER BY id DESC", sheet)
            ?? throw new ApiError(404, "Tờ này chưa được nạp bản đồ.");
        var name = S(row, kind == "dgn" ? "dgn_file" : "gtp_file");
        if (!Regex.IsMatch(name, @"\A[0-9a-f]{32}\.(dgn|gtp)\z")) throw new ApiError(404, "Tờ này không có file GTP.");
        var path = Path.Combine(mapDir, name);
        if (!File.Exists(path)) throw new ApiError(404, "Không thấy file bản đồ trên máy chủ.");
        c.Response.ContentType = "application/octet-stream";
        c.Response.ContentLength = new FileInfo(path).Length;
        await c.Response.SendFileAsync(path, c.RequestAborted);
    }
}
