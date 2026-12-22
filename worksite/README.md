# Kê khai đăng ký đất đai (Chi nhánh Miền Trung, Trắc địa Bản đồ)

Giao diện Next.js 14. Cần backend KkdkServer (ASP.NET, SQL Server Express) chạy ở http://127.0.0.1:8080.

## Trang

- `/`: đăng nhập.
- `/nhap`: Nhân viên kê khai trên bản đồ.
- `/kiem`: Đội trưởng duyệt, trả lại, tổng hợp, xuất báo cáo.
- `/admin`: Admin quản lý tài khoản, tờ bản đồ, nhật ký, và kê khai.
- `/quet`: chụp căn cước trên điện thoại rồi ghi vào thửa.

Mọi vai trò nạp được tờ bản đồ. Đội trưởng và Admin duyệt được cả thửa, biến động do chính mình làm.

## Chạy để phát triển

```powershell
npm install
npm run dev
```

Mở http://localhost:3000. Tài khoản do Admin cấp. Tài khoản Admin đầu tiên lấy từ biến `KKDK_ADMIN_USER`, `KKDK_ADMIN_PASS` của backend.

## Chạy thật trong mạng nội bộ (HTTPS)

Không dùng `npm run dev` khi chạy thật: mật khẩu và số căn cước sẽ đi qua mạng ở dạng đọc được.

1. Backend: đặt `KKDK_HTTPS=1` rồi chạy.
2. Tạo chứng chỉ (thay IP máy chủ và tự đặt mật khẩu cho file):

```powershell
.\tao-chung-chi.ps1 -Ip 192.168.1.7 -Password <mat-khau-file>
```

3. Build và chạy:

```powershell
npm run build
$env:TLS_PFX='kkdk.pfx'; $env:TLS_PASS='<mat-khau-file>'; npm run start:https
```

Mở `https://<IP máy chủ>:3443`. Chứng chỉ tự ký làm trình duyệt cảnh báo lần đầu. Muốn hết cảnh báo thì dùng chứng chỉ do đơn vị cấp.

Không đưa file `.pfx` cho người khác.

## Ảnh vệ tinh Google

Để dùng Google Map Tiles API chính thức, đặt `NEXT_PUBLIC_GOOGLE_TILES_KEY` trước khi `npm run build` (hoặc ghi vào `.env.local`) và giới hạn khoá theo địa chỉ web. Không có khoá thì ảnh tải thẳng từ máy chủ ô ảnh của Google, cách này không được điều khoản Google cho phép.

## Ghi chú

- `app/lib/ocr-scan.js` là mã của Lê Quang Vinh / Trần Đức Linh, dùng theo sự cho phép của tác giả.
- `app/lib/kkdk/` lấy từ web-kkdk.
