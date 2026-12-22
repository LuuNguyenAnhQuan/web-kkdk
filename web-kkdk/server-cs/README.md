# Máy chủ KKĐK C#

Yêu cầu .NET 10 SDK và SQL Server 2025 Express (mặc định instance `.\SQLEXPRESS`).
Máy chủ đọc thư mục `public` chung, tự dựng database và các bảng nếu chưa có.
Tài khoản và dữ liệu SQLite cũ không chuyển sang SQL Server.

## Chạy từ thư mục web-kkdk

```powershell
cd server-cs/KkdkServer
$env:KKDK_ADMIN_USER = Read-Host 'Tên quản trị'
$env:KKDK_ADMIN_PASS = Read-Host 'Mật khẩu quản trị (ít nhất 10 ký tự)'
dotnet run
```

Trình duyệt mặc định: http://127.0.0.1:8080/

| Biến | Mặc định / công dụng |
|---|---|
| KKDK_DB | `Server=.\SQLEXPRESS;Database=kkdk;Integrated Security=True;TrustServerCertificate=True` |
| KKDK_PORT | 8080 (0 để hệ điều hành cấp cổng) |
| KKDK_HOST | 127.0.0.1; IPv6 ví dụ `::1` hoặc `[::1]` |
| KKDK_PUBLIC | Đường dẫn thư mục public ưu tiên; nếu không đặt, dò thư mục public từ thư mục DLL lên các thư mục cha |
| KKDK_HTTPS | 1 để bật thuộc tính Secure của cookie khi đặt sau máy chủ HTTPS |
| KKDK_ADMIN_USER | Tên quản trị lúc chưa có tài khoản |
| KKDK_ADMIN_PASS | Mật khẩu lúc chưa có tài khoản, tối thiểu 10 ký tự |

Khi dùng IPv6, mở URL như `http://[::1]:8080/`. Nên dùng đường dẫn tuyệt đối cho KKDK_PUBLIC; thư mục chỉ định phải tồn tại. Khi không đặt biến này, vị trí làm việc hiện tại không ảnh hưởng đến việc tìm public.

KKDK_DB nhận chuỗi kết nối Microsoft.Data.SqlClient; dùng database kkdk hoặc kkdk_test.
Tài khoản Windows chạy dịch vụ cần quyền tạo database lần đầu, quyền tạo bảng/index và đọc/ghi bảng.
Biến KKDK_DATA của Node không áp dụng cho SQL Server.

## Kiểm thử

Từ web-kkdk, chạy `powershell -NoProfile -File test/chay_test_cs.ps1`.
Script build, xóa và tạo lại **kkdk_test**, cấp cổng riêng, chạy API và dừng tiến trình đã mở.
Kết quả máy chủ ghi trong `02_kiem_thu/cs-server.*.log`.
Có thể chạy `node test/test_api.mjs` với KKDK_TEST_BASE trỏ tới máy chủ thử đã chuẩn bị tài khoản admin_test.
Để kiểm thử GTP với bản đồ mẫu, đặt KKDK_TEST_GTP và KKDK_TEST_DGN trỏ tới hai file mẫu được phép, sau đó chạy `node test/gtp_may_chu_thu.mjs`. Có thể đặt KKDK_TEST_BASE để dùng máy chủ thử ngoài.
