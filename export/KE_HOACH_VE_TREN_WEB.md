# Kế hoạch vẽ trực tiếp trên web

Ngày 22/12/2026. Đây là bản kế hoạch để duyệt, chưa sửa code nào. Đã chỉnh theo cách làm của MicroStation V8i, xem `KIEN_THUC_V8I.md`.

## 1. Mục tiêu

Nhân viên mở tờ bản đồ trên web, nối điểm, vẽ và sửa ranh ngay tại chỗ. Đội trưởng duyệt. Bản vẽ đã duyệt hiện cho mọi người và xuất được ra file DGN để mở bằng MicroStation.

Web lo phần sửa ranh, đo vẽ bổ sung và kê khai. Biên tập tờ bản đồ hoàn chỉnh (khung, ký hiệu, in ấn) vẫn làm trên MicroStation.

## 2. Đang có gì, còn thiếu gì

| Phần | Đang có | Còn thiếu |
|---|---|---|
| Vẽ | Đường cắt để tách thửa | Vẽ đường, vùng, điểm, chữ. Nét chạy theo con trỏ. Hiện chiều dài khi vẽ |
| Bắt điểm | 5 chế độ, mỗi lần chọn một | Tự bắt nhiều kiểu cùng lúc. Hiện mỗi lần rê chuột phải dò mọi đoạn của tờ |
| Sửa ranh | Tách 1 thửa thành 2, gộp nhiều thửa | Kéo đỉnh, nắn ranh giữa hai thửa, tạo thửa mới, tách thành nhiều mảnh |
| Nhập số | Đọc bảng toạ độ từ ảnh, chỉ để xem | Gõ toạ độ, chiều dài, góc. Nạp file điểm đo |
| Hoàn tác | Xoá điểm cuối khi tách | Hoàn tác và làm lại cho mọi thao tác |
| CSDL | Bảng biến động chỉ nhận "tách" và "gộp" | Chỗ lưu nét vẽ và các loại biến động mới |
| Xuất DGN | Thêm đường ranh, xoá cạnh chung, đặt nhãn | Ghi nét vẽ, vùng, chữ. Chưa xoá được ranh nằm trong phần tử nhóm |

## 3. Các giai đoạn

Mỗi giai đoạn dùng được ngay khi xong, không phải chờ giai đoạn sau.

### Giai đoạn 1. Nền vẽ và đo (khối lượng vừa)

Đã làm xong ngày 22/12/2026. Chưa đối chiếu số đo với MicroStation.

Chưa đụng CSDL, rủi ro thấp nhất.

1. Thêm một lớp canvas riêng cho nét đang vẽ, để rê chuột không phải vẽ lại cả tờ.
2. Nét chạy theo con trỏ, hiện chiều dài từng cạnh và diện tích ngay khi vẽ.
3. Tự bắt nhiều kiểu cùng lúc như Multi-snap của V8i, ưu tiên: đỉnh, giao điểm, trung điểm, vuông góc, gần nhất. Chia tờ thành ô lưới để tìm nhanh.
4. Giữ Shift để vẽ vuông góc hoặc thẳng hàng với cạnh trước.
5. Hoàn tác Ctrl+Z, làm lại Ctrl+Y.
6. Công cụ đo: khoảng cách, diện tích, góc.
7. Hiện toạ độ VN-2000 của con trỏ, ghi rõ Bắc (X) và Đông (Y).
8. Sửa danh sách level ranh thửa cho đúng quy định và dùng chung cho cả phần dựng thửa lẫn phần xuất DGN.

### Giai đoạn 2. Nối điểm và lưu nét vẽ (khối lượng lớn)

1. Đã làm ngày 22/12/2026: nạp file điểm mia (CSV, TXT, Excel .xlsx), hiện điểm kèm tên trên bản đồ, lưu trên máy chủ theo tờ.
2. Đã làm ngày 22/12/2026: nối điểm bằng cách bấm, hoặc gõ dãy số hiệu như `1-2-3-7-1`.
3. Đã làm đường và vùng khép kín. Còn điểm, chữ ghi chú, chọn level, màu, kiểu nét.
4. Ô nhập kiểu AccuDraw: gõ toạ độ, hoặc chiều dài kèm góc. Khoá được từng giá trị. Chọn được góc kiểu V8i hoặc phương vị.
5. Sửa nét đã vẽ: kéo đỉnh, thêm đỉnh, xoá đỉnh, di chuyển, sao chép, song song, cắt và kéo dài.
6. Đã làm: lưu lên máy chủ và chờ duyệt. Chưa có bước nháp riêng, lưu là gửi duyệt luôn.

### Giai đoạn 3. Sửa ranh thửa (khối lượng lớn, cần kiểm kỹ nhất)

1. **Nắn ranh:** kéo đỉnh chung thì các thửa kề đổi theo cùng lúc, không hở, không chồng.
2. **Tạo thửa mới** từ vùng vừa vẽ (đã làm ngày 22/12/2026) hoặc từ bảng toạ độ đã đọc (chưa làm).
3. **Tách nhiều mảnh** trong một lần. Tách theo diện tích cho trước, ví dụ cắt đúng 100 m².
4. Kiểm lỗi trước khi lưu: ranh hở, ranh tự cắt, chồng lấn, mảnh quá nhỏ.
5. Hiện bảng so diện tích trước và sau của từng thửa để Đội trưởng duyệt.

### Giai đoạn 4. Xuất DGN (khối lượng vừa, rủi ro kỹ thuật cao nhất)

1. Ghi nét vẽ, vùng và chữ đã duyệt vào bản sao DGN. File gốc giữ nguyên.
2. Ghi ranh sau khi nắn: xoá đoạn cũ, vẽ đoạn mới.
3. Xử lý ranh nằm trong phần tử nhóm. Nếu không ghi được thì báo rõ thửa nào.
4. Xuất thêm DXF cho các phần đã vẽ.

### Giai đoạn 5. Bổ trợ (làm sau)

1. Chèn ảnh UAV làm nền để vẽ theo. Menu đã có sẵn nhưng đang tắt, src gốc có bộ đọc ảnh.
2. Vẽ trên máy tính bảng bằng ngón tay hoặc bút.
3. Báo khi hai người cùng sửa một khu vực.

## 4. Thao tác và phím tắt dự kiến

Thêm nút **Vẽ** vào thanh nút nhanh, bấm vào mới mở thanh công cụ vẽ. Người chỉ kê khai không thấy rối thêm.

| Phím | Việc |
|---|---|
| L, V, D, T (khi chưa vẽ) | Chọn công cụ đường, vùng, điểm, chữ |
| M (khi chưa vẽ) | Đo |
| D, A, X, Y (khi đang vẽ) | Khoá khoảng cách, góc, X, Y như AccuDraw |
| M, O, P (khi đang vẽ) | Đổi kiểu nhập, dời gốc đo, gõ toạ độ |
| N, I, K (khi đang vẽ) | Bắt gần nhất, bắt giao điểm, chia đều cạnh |
| Backspace | Xoá điểm cuối |
| Ctrl+Z, Ctrl+Y | Hoàn tác, làm lại |
| Enter hoặc chuột phải | Kết thúc nét |
| Esc | Huỷ |
| Gõ số khi đang vẽ | Nhập chiều dài, góc hoặc toạ độ |

## 5. Quyền và duyệt

| Vai trò | Vẽ, lưu nháp | Gửi duyệt | Duyệt | Xuất DGN |
|---|---|---|---|---|
| Nhân viên | Có | Có | Không | Không |
| Đội trưởng | Có | Có | Có | Có |
| Admin | Có | Có | Có | Có |

Đội trưởng hiện đã tách, gộp được thửa, nên cũng cho vẽ. Quyền sửa dữ liệu kê khai giữ như bây giờ. Sửa lên phần người khác đã làm thì vẫn báo vào hòm thư như hiện nay.

## 6. Thay đổi kỹ thuật

**CSDL**
- Bảng mới `map_drawings`: tờ, loại nét, level, kiểu nét, toạ độ, trạng thái, phiên bản, người vẽ, người duyệt, thời gian.
- Bảng mới `survey_points`: tờ, số hiệu, toạ độ, độ cao, mã, người nạp.
- `parcel_changes` nhận thêm loại "nắn ranh" và "thửa mới". Dữ liệu tách, gộp cũ giữ nguyên.

**Máy chủ**
- API nét vẽ: đọc, thêm, sửa, gửi duyệt, duyệt, huỷ.
- Máy chủ tự kiểm lại diện tích, chồng lấn và phiên bản, không tin số liệu trình duyệt gửi lên.

**Giao diện**
- Chuyển phần công cụ khỏi `kkdk-app.tsx` (gần 650 dòng) sang file riêng trước khi thêm công cụ, để code dễ kiểm tra.
- Mỗi công cụ một file nhỏ. Phép tính hình học để riêng và có kiểm thử tự động.
- Giữ nguyên toạ độ gốc của DGN, chỉ đổi sang mét khi hiện hoặc nhập.
- Không cần cài thêm thư viện nào.

## 7. Rủi ro và cách xử lý

| Rủi ro | Cách xử lý |
|---|---|
| File DGN xuất ra mở lỗi trong MicroStation | Luôn ghi vào bản sao. Anh mở thử vài tờ thật trước khi dùng chính thức |
| Nắn ranh làm sai diện tích pháp lý | Hiện chênh lệch từng thửa, vượt ngưỡng thì cảnh báo. Diện tích trên giấy chỉ đổi khi được duyệt |
| Nhầm trục X, Y (VN-2000 lấy X là hướng Bắc) | Hiện điểm trên bản đồ để xem trước, có nút đổi trục |
| Hai người sửa cùng ranh | Kiểm phiên bản như đang làm với thửa, người lưu sau được báo |
| Nạp lại tờ mới khi còn nét chờ duyệt | Đánh dấu nét vẽ theo bản đồ cũ, bắt xem lại trước khi duyệt |
| Ranh gốc có chỗ nối kiểu chữ T bị hở | Báo vị trí hở, không tự sửa bản đồ gốc |

## 8. Tiêu chí hoàn thành

- Giai đoạn 1: rê chuột vẽ trên tờ 118 (827 thửa) không giật. Số đo khớp MicroStation trong 1 cm.
- Giai đoạn 2: nạp file điểm đo, nối thành vùng, lưu, đăng nhập máy khác vẫn thấy sau khi duyệt.
- Giai đoạn 3: nắn ranh giữa hai thửa thì tổng diện tích không đổi, không có khe hở. Huỷ thì trở về đúng như cũ.
- Giai đoạn 4: mở file xuất trong MicroStation, nét nằm đúng vị trí và đúng level.
- Mỗi giai đoạn: thử trên CSDL riêng, đủ 3 vai trò, chạy lại toàn bộ kiểm thử cũ.

## 9. Nên làm trước khi bắt đầu

1. Đưa code vào Git. Hiện chưa có, nên khó xem lại và khó quay lui khi sửa nhiều.
2. Sao lưu CSDL trước khi thêm bảng.
3. Dòng của bảng thuộc tính chỉ vẽ phần đang nhìn thấy, để tờ vài nghìn thửa vẫn nhanh.

## 10. Cần anh quyết định

Cột bên phải là phương án em chọn sẵn. Anh không đổi gì thì em làm theo đó.

| Câu hỏi | Em đề xuất |
|---|---|
| Làm giai đoạn nào trước | Giai đoạn 1 rồi 2 |
| Nhân viên có được nắn ranh không | Được, nhưng phải duyệt mới có hiệu lực |
| Ngưỡng cảnh báo lệch diện tích khi nắn ranh | Theo bảng hạn sai của Thông tư 26/2024, tuỳ tỷ lệ tờ. Ví dụ 1:500, thửa 100 m² là 0,81 m² |
| Nét vẽ mới nằm ở level nào | Nháp ở level 62, bảng quy định không dùng. Ranh đã duyệt về level 10 |
| Số thửa sau khi tách | Giữ như hiện nay. Quy định dùng số tạm 10-1, 10-2 đến khi đăng ký xong, anh muốn thì em đổi |

Cần anh gửi:
- Một file điểm đo thật (CSV hoặc TXT) để em làm đúng định dạng máy anh dùng. Cần cho giai đoạn 2.
- Bảng level của đơn vị, nếu khác Thông tư 26/2024.
- Tỷ lệ của từng tờ bản đồ, để tính hạn sai diện tích.
