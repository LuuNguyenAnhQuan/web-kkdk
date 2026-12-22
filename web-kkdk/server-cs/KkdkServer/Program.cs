using Microsoft.Data.SqlClient;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Features;

var builder = WebApplication.CreateBuilder(args);
var port = Environment.GetEnvironmentVariable("KKDK_PORT") ?? "8080";
var host = Environment.GetEnvironmentVariable("KKDK_HOST") ?? "127.0.0.1";
if (host.Contains(':') && !host.StartsWith('[')) host = $"[{host}]";
builder.WebHost.UseUrls($"http://{host}:{port}");
// Giới hạn chung 10 MB; riêng nạp bản đồ tự nâng lên sau khi đã kiểm tra đăng nhập.
builder.WebHost.ConfigureKestrel(o => { o.Limits.MaxRequestBodySize = 10 * 1024 * 1024; o.AddServerHeader = false; });
// Địa chỉ web thật (https://tenmien). Có đặt thì từ chối yêu cầu ghi gửi từ trang khác.
var origin = Environment.GetEnvironmentVariable("KKDK_ORIGIN");
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.PropertyNamingPolicy = null);
var connection = new SqlConnectionStringBuilder(Environment.GetEnvironmentVariable("KKDK_DB") ??
    @"Server=.\SQLEXPRESS;Database=kkdk;Integrated Security=True;TrustServerCertificate=True");
if (connection.InitialCatalog is not ("kkdk" or "kkdk_test" or "kkdk_dev"))
    throw new InvalidOperationException("KKDK_DB phải dùng database kkdk, kkdk_test hoặc kkdk_dev.");
var catalog = connection.InitialCatalog;
var master = new SqlConnectionStringBuilder(connection.ConnectionString) { InitialCatalog = "master" };
using (var db = new Db(master.ConnectionString))
{
    if (db.Scalar("SELECT DB_ID(@p0)", catalog) is null or DBNull)
        db.Exec($"CREATE DATABASE [{catalog}]");
}
var configuredPublic = Environment.GetEnvironmentVariable("KKDK_PUBLIC");
string publicDir;
if (!string.IsNullOrWhiteSpace(configuredPublic))
{
    publicDir = Path.TrimEndingDirectorySeparator(Path.GetFullPath(configuredPublic));
    if (!Directory.Exists(publicDir)) throw new DirectoryNotFoundException("Không tìm thấy KKDK_PUBLIC: " + publicDir);
}
else
{
    var directory = new DirectoryInfo(AppContext.BaseDirectory);
    while (directory != null && !Directory.Exists(Path.Combine(directory.FullName, "public")))
        directory = directory.Parent;
    publicDir = directory == null ? throw new DirectoryNotFoundException("Không tìm thấy public") : Path.Combine(directory.FullName, "public");
}
var publicPrefix = Path.EndsInDirectorySeparator(publicDir) ? publicDir : publicDir + Path.DirectorySeparatorChar;
// Bản đồ đã nạp nằm ngoài public: chỉ lấy được qua API có đăng nhập.
var dataDir = Environment.GetEnvironmentVariable("KKDK_DATA");
var mapDir = Path.GetFullPath(string.IsNullOrWhiteSpace(dataDir) ? Path.Combine(publicDir, "..", "data", "maps") : Path.Combine(dataDir, "maps"));
if (mapDir.StartsWith(publicPrefix, StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("KKDK_DATA không được nằm trong public.");
Directory.CreateDirectory(mapDir);
var api = new Api(connection.ConnectionString, publicDir, mapDir);
using (var db = new Db(connection.ConnectionString))
{
    db.Exec(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "schema.sql")));
    api.EnsureAdmin(db);
}
var app = builder.Build();
app.Run(async ctx =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
    ctx.Response.Headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data: blob: https://mt1.google.com https://wayback.maptiles.arcgis.com; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://s3-us-west-2.amazonaws.com/config.maptiles.arcgis.com/; worker-src 'self' blob:; frame-ancestors 'none'";
    try
    {
        string raw = ctx.Features.Get<IHttpRequestFeature>()!.RawTarget!;
        string path = raw.Split('?', 2)[0];
        if (path.StartsWith("/api/", StringComparison.Ordinal))
        {
            var from = ctx.Request.Headers.Origin.ToString();
            if (!string.IsNullOrEmpty(origin) && from.Length > 0 && ctx.Request.Method is not ("GET" or "HEAD")
                && !string.Equals(from, origin, StringComparison.OrdinalIgnoreCase))
                throw new ApiError(403, "Yêu cầu gửi từ trang không được phép.");
            var result = await api.Handle(ctx, path);
            if (result != null) await ctx.Response.WriteAsJsonAsync(result); // null: đã gửi file
        }
        else
        {
            if (ctx.Request.Method is not ("GET" or "HEAD"))
            { ctx.Response.StatusCode = 405; ctx.Response.ContentType = "text/plain; charset=utf-8"; await ctx.Response.WriteAsync("Không cho phép."); return; }
            string rel = path == "/" ? "index.html" : Uri.UnescapeDataString(path[1..]);
            string full = Path.GetFullPath(Path.Combine(publicDir, rel));
            if (!full.StartsWith(publicPrefix, StringComparison.OrdinalIgnoreCase))
            { ctx.Response.StatusCode = 403; ctx.Response.ContentType = "text/plain; charset=utf-8"; await ctx.Response.WriteAsync("Cấm."); return; }
            if (!File.Exists(full))
            { ctx.Response.StatusCode = 404; ctx.Response.ContentType = "text/plain; charset=utf-8"; await ctx.Response.WriteAsync("Không thấy tệp."); return; }
            ctx.Response.ContentType = Path.GetExtension(full) switch {
                ".html" => "text/html; charset=utf-8", ".js" => "text/javascript; charset=utf-8",
                ".css" => "text/css; charset=utf-8", ".svg" => "image/svg+xml", ".png" => "image/png",
                ".wasm" => "application/wasm", ".json" => "application/json; charset=utf-8", _ => "application/octet-stream"
            };
            ctx.Response.ContentLength = new FileInfo(full).Length;
            if (ctx.Request.Method != "HEAD") await ctx.Response.SendFileAsync(full);
        }
    }
    catch (ApiError e)
    {
        if (ctx.Response.HasStarted) { ctx.Abort(); return; }
        ctx.Response.StatusCode = e.Status;
        await ctx.Response.WriteAsJsonAsync(new { error = e.Message });
    }
    catch (Exception e)
    {
        app.Logger.LogError(e, "Lỗi xử lý yêu cầu");
        if (ctx.Response.HasStarted) { ctx.Abort(); return; }
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new { error = "Lỗi máy chủ." });
    }
});
app.Run();
