# Đưa web Kê khai vào sử dụng thật

## 1. Bạn chuẩn bị

| Việc | Ghi chú |
|---|---|
| Máy chủ Windows Server 2019 trở lên (hoặc Windows 10/11 bật 24/7) | Từ 4 GB RAM, có địa chỉ IP công khai cố định |
| Tên miền | Tạo bản ghi **A** trỏ tên miền về IP máy chủ |
| Mở cổng 80, 443 trên bảng điều khiển của nhà cung cấp máy chủ | Không mở 3000, 8080, 1433 |
| Cài SQL Server Express và công cụ `sqlcmd` | Người cài SQL là quản trị SQL |
| Cài .NET 10 SDK | Cần SDK, không chỉ Runtime |
| Cài Node.js bản LTS | |
| Tải `caddy.exe` từ https://caddyserver.com/download, đặt ở `C:\caddy` | Caddy tự xin và gia hạn chứng chỉ HTTPS |

Trước khi làm, hỏi đơn vị: số căn cước và thông tin chủ đất có được đặt trên máy chủ thuê không (Luật Bảo vệ dữ liệu cá nhân).

## 2. Cài

Chép `kkdk-trien-khai.zip` lên máy chủ, giải nén, mở PowerShell **Run as administrator** trong thư mục đó:

```powershell
Set-ExecutionPolicy -Scope Process Bypass -Force
```

```powershell
.\cai_dat.ps1 -TenMien kekhai.tendonvi.vn -SaoLuu D:\sao-luu-kkdk
```

Script hỏi tên đăng nhập và mật khẩu quản trị đầu tiên. Mật khẩu từ 10 ký tự, có cả chữ và số, không chứa tên đăng nhập hay chuỗi dễ đoán. Nên dài từ 12 ký tự và không dùng lại ở nơi khác.

Web bắt đầu trống: vào tạo tài khoản cho từng người, rồi nạp tờ bản đồ.

### Muốn mang dữ liệu cũ sang

1. Ở máy cũ, sao lưu CSDL và chép cả thư mục dữ liệu (`maps`, `avatars`).
2. Trên máy chủ, khôi phục thành CSDL tên `kkdk_cu`. Chép hai thư mục vào `C:\kkdk\du-lieu`.
3. Chạy lệnh cài thêm `-ChuyenTu kkdk_cu`.

Chỉ làm ở lần cài đầu. Dữ liệu thử (tài khoản `testadmin`, `nhap01`..., thửa nhập giả) sẽ đi theo, nên không mang sang nếu không cần.

## 3. Sau khi cài

- [ ] Mở `https://tenmien`, thấy ổ khoá trên trình duyệt, đăng nhập được.
- [ ] Nếu mang dữ liệu cũ sang: đặt lại mật khẩu cho **mọi** tài khoản và khoá tài khoản thử. Luật mật khẩu mới chỉ áp dụng khi đặt, mật khẩu cũ yếu vẫn đăng nhập được.
- [ ] Trên điện thoại (dùng 4G) mở `https://tenmien/quet`.
- [ ] Nạp một tờ, kê khai một thửa, duyệt, xuất file DGN.
- [ ] Chạy `Start-ScheduledTask KKDK-SaoLuu`, xem có file trong thư mục sao lưu.
- [ ] Khởi động lại máy chủ, web tự lên.
- [ ] Đặt lịch chép bản sao lưu sang một máy khác. Sao lưu nằm cùng máy chủ thì mất máy là mất cả.

## 4. Cập nhật phiên bản

Giải nén bộ cài mới rồi chạy lại đúng lệnh ở mục 2. Dữ liệu và tài khoản giữ nguyên. Web ngừng vài phút trong lúc build.

## 5. Khi có sự cố

| Hiện tượng | Xem ở đâu |
|---|---|
| Trình duyệt báo không an toàn hoặc không vào được | Tên miền đã trỏ đúng IP chưa, cổng 80 và 443 đã mở chưa, `C:\kkdk\log\caddy.log` |
| Trang hiện nhưng đăng nhập lỗi máy chủ | `C:\kkdk\log\backend.log` |
| Trang trắng hoặc lỗi 502 | `C:\kkdk\log\web.log` |
| Sao lưu lỗi | `C:\kkdk\log\sao_luu.log` |

## 6. Bảo vệ đã có và còn thiếu

Đã có:

- HTTPS và HSTS. Chỉ mở cổng 80 và 443. Web chạy bằng tài khoản quyền thấp.
- Khoá đăng nhập theo địa chỉ IP (5 lần sai cho một tên, 20 lần cho mọi tên, trong 15 phút). Khoá cả tài khoản sau 30 lần sai.
- Mật khẩu băm, có luật độ mạnh. Cookie phiên HttpOnly, Secure, SameSite=Strict, hết hạn sau 8 giờ.
- Từ chối yêu cầu ghi gửi từ trang web khác. Chính sách nội dung (CSP) chỉ cho chạy mã của chính web. Không cho nhúng web vào trang khác.
- Giới hạn dung lượng gửi lên: 10 MB, riêng file bản đồ 2 x 64 MB.
- Next.js 15.5.31, bản vá các lỗ hổng nghiêm trọng đã công bố tính đến lúc đóng gói.
- Nhật ký hệ thống ghi địa chỉ IP của mỗi lần đăng nhập.

Còn thiếu:

- Xác thực hai bước.
- Mã hoá file sao lưu và ổ đĩa. Bật BitLocker trên máy chủ nếu nhà cung cấp cho phép.
- `npm audit` còn báo thư viện `postcss` đi kèm Next. Nó chỉ xử lý CSS của chính web lúc build.
- Người biết tên đăng nhập và dùng nhiều địa chỉ IP vẫn khoá tạm được tài khoản.

Việc định kỳ: cập nhật Windows, chạy `npm audit` mỗi tháng. Nếu chỉ nhân viên dùng, đặt máy chủ sau VPN sẽ an toàn hơn nhiều. Không web nào an toàn tuyệt đối.
