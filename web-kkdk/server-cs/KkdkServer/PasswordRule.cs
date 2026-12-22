// Luật đặt mật khẩu mới. Mật khẩu đang dùng không bị kiểm tra lại khi đăng nhập.
static class PasswordRule
{
    public const string Text = "Mật khẩu ít nhất 10 ký tự, có cả chữ và số, không chứa tên đăng nhập hay chuỗi dễ đoán.";
    static readonly string[] Common = ["password", "matkhau", "123456", "654321", "qwerty", "111111"];

    public static bool Ok(string password, string username)
        => password.Length is >= 10 and <= 128
           && password.Any(char.IsLetter) && password.Any(char.IsDigit)
           && !(username.Length >= 3 && password.Contains(username, StringComparison.OrdinalIgnoreCase))
           && !Common.Any(x => password.Contains(x, StringComparison.OrdinalIgnoreCase));
}
