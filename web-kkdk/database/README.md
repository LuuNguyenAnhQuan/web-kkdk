# Cơ sở dữ liệu SQL Server cho web Kê khai

| File | Việc |
|---|---|
| `01_tao_csdl.sql` | Tạo CSDL `kkdk`, bảng, ràng buộc, chỉ mục, bảng xem |
| `02_chuyen_du_lieu.sql` | Chép dữ liệu từ CSDL cũ sang `kkdk` |
| `03_tai_khoan_chay_web.sql` | Tài khoản chỉ đọc, ghi cho backend (không bắt buộc) |
| `sao_luu.ps1` | Sao lưu CSDL và tệp bản đồ |

## Đưa lên máy chủ

Máy chủ cần SQL Server 2017 trở lên (Express được) và .NET 10.

1. Tắt web.
2. Tạo CSDL:

```powershell
sqlcmd -S .\SQLEXPRESS -E -C -b -i 01_tao_csdl.sql
```

3. Chọn một trong hai:
   - **Bắt đầu trống.** Đặt `KKDK_ADMIN_USER`, `KKDK_ADMIN_PASS` (ít nhất 10 ký tự) rồi bật backend, sau đó nạp tờ bản đồ trên web.
   - **Mang dữ liệu cũ sang.** Sửa `@Nguon` trong `02_chuyen_du_lieu.sql`, chạy nó trước khi bật web, rồi chép cả thư mục `KKDK_DATA` cũ (gồm `maps` và `avatars`) sang máy chủ. CSDL lưu tên file, còn file bản đồ nằm trên đĩa, thiếu thư mục này thì không mở được tờ.
4. Bật backend:

```powershell
$env:KKDK_DB='Server=.\SQLEXPRESS;Database=kkdk;Integrated Security=True;TrustServerCertificate=True'
```

```powershell
$env:KKDK_DATA='D:\kkdk-data'
```

```powershell
dotnet run --project ..\server-cs\KkdkServer
```

Dữ liệu cũ ở máy khác: sao lưu ở máy cũ, khôi phục trên máy chủ thành CSDL tên `kkdk_cu`, rồi đặt `@Nguon = N'kkdk_cu'`.

## Sao lưu hằng ngày

```powershell
.\sao_luu.ps1 -DuLieu D:\kkdk-data -Dich E:\sao-luu-kkdk
```

SQL Server Express không tự đặt lịch được. Dùng Task Scheduler của Windows chạy lệnh trên mỗi đêm. Chế độ khôi phục là SIMPLE, nên sự cố giữa ngày sẽ mất dữ liệu từ lần sao lưu gần nhất.

## Xem nhanh số liệu trong SSMS

```sql
SELECT * FROM kkdk.dbo.v_tien_do;
SELECT TOP 100 * FROM kkdk.dbo.v_thua ORDER BY sua_luc_gio_vn DESC;
```

`01_tao_csdl.sql` chép phần bảng từ `server-cs/KkdkServer/schema.sql`. Thêm cột mới thì sửa cả hai.
