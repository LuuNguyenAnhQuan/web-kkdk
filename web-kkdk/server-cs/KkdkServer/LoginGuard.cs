using System.Collections.Concurrent;
using System.Net;

// Chặn dò mật khẩu theo địa chỉ IP, dùng khi web mở ra Internet (KKDK_PROXY=1).
// Proxy HTTPS (Caddy) ghi địa chỉ thật của người dùng vào X-Real-IP.
// Bộ đếm nằm trong bộ nhớ: khởi động lại backend thì đếm lại từ đầu.
static class LoginGuard
{
    const int PerAccount = 5;   // một địa chỉ, một tên đăng nhập
    const int PerAddress = 20;  // một địa chỉ, mọi tên đăng nhập
    const long WindowMs = 900000;
    static readonly bool Enabled = Environment.GetEnvironmentVariable("KKDK_PROXY") == "1";
    static readonly ConcurrentDictionary<string, (int Count, long Until)> Fails = new();

    // Số lần sai cộng dồn thì khoá cả tài khoản. Sau proxy đặt cao hơn để một người lạ
    // không khoá được tài khoản của người khác: địa chỉ của họ bị chặn trước.
    public static int AccountLimit => Enabled ? 30 : 5;

    // Null khi không chạy sau proxy: chỉ còn khoá theo tài khoản như cũ.
    public static string? Address(HttpContext c)
    {
        if (!Enabled) return null;
        var remote = c.Connection.RemoteIpAddress;
        var header = c.Request.Headers["X-Real-IP"].ToString();
        // Chỉ tin X-Real-IP khi yêu cầu đến từ chính máy chủ.
        var address = remote != null && IPAddress.IsLoopback(remote) && IPAddress.TryParse(header, out var real) ? real : remote;
        if (address is { IsIPv4MappedToIPv6: true }) address = address.MapToIPv4();
        // Một thuê bao IPv6 có cả dải /64: đếm theo dải để đổi địa chỉ không né được.
        if (address is { AddressFamily: System.Net.Sockets.AddressFamily.InterNetworkV6 })
            return Convert.ToHexString(address.GetAddressBytes(), 0, 8) + "/64";
        return address?.ToString();
    }

    static string Key(string address, string username) => address + " " + username.ToLowerInvariant();
    static int Count(string key, long now) => Fails.TryGetValue(key, out var f) && f.Until > now ? f.Count : 0;

    public static bool Blocked(string? address, string username, long now)
        => address != null && (Count(address, now) >= PerAddress || Count(Key(address, username), now) >= PerAccount);

    public static void Failed(string? address, string username, long now)
    {
        if (address == null) return;
        foreach (var key in new[] { address, Key(address, username) })
            Fails.AddOrUpdate(key, (1, now + WindowMs), (_, f) => f.Until > now ? (f.Count + 1, f.Until) : (1, now + WindowMs));
        if (Fails.Count > 10000)
            foreach (var old in Fails.Where(x => x.Value.Until <= now).ToArray()) Fails.TryRemove(old.Key, out _);
    }

    public static void Succeeded(string? address, string username)
    {
        if (address != null) Fails.TryRemove(Key(address, username), out _);
    }
}
