using System.Text.Json;

// Ảnh đại diện: mỗi người chỉ đọc và ghi ảnh của chính mình. Tệp nằm cạnh thư mục bản đồ, ngoài public.
sealed partial class Api
{
    const int AvatarBytes = 200_000;

    async Task<object> Avatar(Db db, HttpContext c)
    {
        var u = User(db, c);
        var dir = Path.Combine(mapDir, "..", "avatars");
        var file = Path.Combine(dir, Id(u) + ".jpg");
        if (c.Request.Method == "GET")
        {
            if (!File.Exists(file)) throw new ApiError(404, "Chưa có ảnh đại diện.");
            c.Response.ContentType = "image/jpeg";
            await c.Response.SendFileAsync(Path.GetFullPath(file));
            return null!;
        }
        if (c.Request.Method != "PUT") throw new ApiError(404, "Không có API này.");
        var image = Get(await Body(c, AvatarBytes * 2), "image");
        var bytes = new byte[AvatarBytes];
        if (image.ValueKind != JsonValueKind.String || !Convert.TryFromBase64String(image.GetString()!, bytes, out var length)
            || length < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8)
            throw Bad("Ảnh đại diện phải là JPEG dưới 200 KB.");
        Directory.CreateDirectory(dir);
        await File.WriteAllBytesAsync(file, bytes[..length]);
        Audit(db, Id(u), "set_avatar");
        return new { ok = true };
    }
}
