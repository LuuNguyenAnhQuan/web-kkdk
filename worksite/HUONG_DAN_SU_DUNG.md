# Hướng dẫn sử dụng web Kê khai đăng ký đất đai

Chi nhánh miền Trung, Công ty TNHH MTV Trắc địa Bản đồ. Tác giả: Lưu Nguyễn Anh Quân, Trần Đức Linh. Bản ngày 22/12/2026.

## 1. Web dùng để làm gì

Web nội bộ để kê khai thông tin chủ sử dụng đất trên tờ bản đồ địa chính (file DGN). Nhân viên kê khai, Đội trưởng duyệt, Admin quản lý hệ thống. Dữ liệu lưu trên máy chủ của đơn vị, mọi lần sửa đều có lịch sử.

Quy trình chung:

1. Nạp tờ bản đồ (file DGN, kèm GTP nếu có).
2. Kê khai từng thửa: gõ tay, đọc từ căn cước hoặc đọc từ sổ đỏ.
3. Đội trưởng duyệt hoặc trả lại kèm lý do.
4. Xuất file DGN và báo cáo.

### Trạng thái của thửa

| Trạng thái | Nghĩa | Sửa được không |
|---|---|---|
| Chưa kê khai | Chỉ có thông tin đọc từ nhãn bản đồ | Được |
| Chờ duyệt | Đã lưu kê khai, đợi duyệt | Được |
| Trả lại | Người duyệt yêu cầu sửa, có lý do | Được, lưu lại thì về Chờ duyệt |
| Đã duyệt | Đã chốt | Không, trừ khi được mở lại |

### Ai thấy gì

| Nội dung | Người kê khai thửa đó, Đội trưởng, Admin | Người khác |
|---|---|---|
| Kê khai chờ duyệt hoặc bị trả lại | Thấy giá trị mới | Thấy giá trị cũ (bản đã công bố), trạng thái vẫn đổi |
| Kê khai đã duyệt | Thấy | Thấy |
| Tách, gộp chờ duyệt | Người tạo, Đội trưởng, Admin thấy | Thấy ranh cũ |
| Thửa mới, nét vẽ chờ duyệt | Người vẽ, Đội trưởng, Admin thấy | Không thấy |
| Điểm mia | Thấy | Thấy, bật khi cần |

Màn hình tự tải lại dữ liệu 15 giây một lần. Đang sửa dở hoặc đang tách, gộp, vẽ thì chờ lưu xong mới tải.

### Chuông thông báo

Nút hình chuông trên thanh trên cùng, thay cho nút Hòm thư cũ. Có thông báo mới thì chuông rung, số đỏ là số mục chưa xem. Số này cũng hiện trên tên tab của trình duyệt. Chuông gồm:

- Có người sửa, tách hoặc gộp thửa mà người khác đã kê khai. Người sửa gần nhất trước đó và mọi Đội trưởng nhận thông báo này.
- Thửa bạn kê khai bị trả lại, kèm lý do.
- Lời mời kết bạn, bấm **Đồng ý** hoặc **Từ chối** ngay trong bảng.
- Có người đồng ý kết bạn, thêm bạn vào nhóm hoặc đưa bạn ra khỏi nhóm.
- Tin nhắn chưa đọc, bấm **Xem tin** để mở.

Đóng bảng thông báo là đánh dấu đã đọc. Bấm **Xem thửa** để tới thửa đó (khi đang mở đúng tờ).

### Trò chuyện

Nút hình khung chat cạnh chuông. Mở khung chat vẫn làm việc trên bản đồ được.

- **Kết bạn:** gõ họ và tên vào ô tìm, không cần gõ dấu, rồi bấm **Kết bạn**. Người kia đồng ý thì hai người nhắn tin được. Hai người trùng họ tên thì có kèm tên đăng nhập để phân biệt.
- **Nhắn tin:** Enter để gửi, Shift+Enter để xuống dòng, mỗi tin tối đa 2000 ký tự. Tin mới tới sau khoảng 3 giây khi đang mở khung chat, 10 giây khi đóng.
- **Thu hồi:** đưa chuột vào tin của mình, bấm **Thu hồi** hai lần. Nội dung bị xoá hẳn với mọi người.
- **Nhóm:** bấm **Tạo nhóm**, đặt tên, chọn bạn bè. Người tạo là trưởng nhóm, được đổi tên, thêm và đưa người ra. Ai cũng tự rời nhóm được. Trưởng nhóm rời thì người vào sớm nhất lên thay. Người vào sau chỉ thấy tin từ lúc vào.
- **Riêng tư:** chỉ người trong cuộc trò chuyện xem được tin trên web, Admin cũng không xem được. Tin lưu trong CSDL không mã hoá, nên người quản trị máy chủ vẫn đọc được bằng công cụ CSDL.

### Ai làm được gì

| Việc | Nhân viên | Đội trưởng | Admin |
|---|---|---|---|
| Xem bản đồ, lọc, xem lịch sử thửa | ✓ | ✓ | ✓ |
| Nạp tờ bản đồ | ✓ | ✓ | ✓ |
| Sửa trực tiếp trên bảng thuộc tính | ✓ | | ✓ |
| Ghi thông tin từ căn cước, sổ đỏ | ✓ | ✓ | ✓ |
| Tách, gộp thửa | ✓ | ✓ | ✓ |
| Nạp điểm mia, vẽ thửa mới, nét vẽ | ✓ | ✓ | ✓ |
| Duyệt, trả lại (kể cả việc mình làm) | | ✓ | ✓ |
| Mở lại thửa đã duyệt | | ✓ | ✓ |
| Xoá, khôi phục thửa | | ✓ | ✓ |
| Xuất file DGN, báo cáo tổng hợp | | ✓ | ✓ |
| Xuất lịch sử kê khai (CSV) | ✓ | ✓ | ✓ |
| Ẩn tờ bản đồ | | | ✓ |
| Quản lý tài khoản, nhật ký hệ thống | | | ✓ |

## 2. Đăng nhập và tài khoản

- Mở địa chỉ web, nhập tên đăng nhập và mật khẩu do Admin cấp. Web tự chuyển tới trang của vai trò.
- Nhập sai 5 lần thì tài khoản bị khoá 15 phút.
- Phiên đăng nhập dài 8 giờ, hết giờ phải đăng nhập lại.
- Đổi mật khẩu: **Hệ thống → Đổi mật khẩu**. Mật khẩu mới ít nhất 10 ký tự, có cả chữ và số, không chứa tên đăng nhập hay chuỗi dễ đoán như `123456`. Các thiết bị khác bị đăng xuất.
- Đổi ảnh đại diện: bấm vào hình tròn cạnh tên, chọn ảnh.
- **Hệ thống → Đăng nhập tài khoản khác** hoặc **Đăng xuất**.

## 3. Màn hình làm việc

| Khu vực | Có gì |
|---|---|
| Thanh trên cùng | Menu Hệ thống, Bản đồ, Công cụ, Quét OCR, chuông thông báo, trò chuyện, tên người đang dùng |
| Dòng thông báo | Kết quả thao tác vừa làm. Lỗi hiện thêm ở góc phải màn hình |
| Giữa | Bản đồ |
| Dưới | Bảng dữ liệu thuộc tính |
| Phải | Bảng lớp bản đồ, có danh sách bản đồ ốp ở trên cùng |
| Trái | Bảng duyệt, lịch sử biến động (khi mở) |

Trên bản đồ: kéo để di chuyển, cuộn chuột để phóng to thu nhỏ, bấm **Thu về vừa khung** để xem cả tờ. Bấm vào một thửa để xem thẻ thông tin và lịch sử sửa.

Góc trên bên phải bản đồ có nút nhanh: **Tách**, **Gộp**, **Vẽ**, **Đo**, **Vệ tinh**, **Loại đất**. Góc dưới bên trái hiện toạ độ VN-2000 của con trỏ: Bắc (X), Đông (Y).

### Phím tắt

| Phím | Việc |
|---|---|
| Ctrl+S | Lưu phần đang sửa |
| Esc | Đóng thẻ thửa hoặc công cụ đang mở |
| Enter trong ô tìm | Tới thửa tìm thấy |
| Enter, Shift+Enter trong bảng | Xuống dòng dưới, lên dòng trên cùng cột |
| M | Mở hoặc đóng công cụ đo |
| V | Mở hoặc đóng công cụ vẽ |
| Ctrl+Z, Ctrl+Y khi đo, vẽ, tách thửa | Hoàn tác, làm lại từng điểm |
| Backspace khi đo, vẽ, tách thửa | Như Ctrl+Z |
| Giữ Shift khi đo, vẽ, tách thửa | Đi thẳng hoặc vuông góc với cạnh trước |
| Enter hoặc chuột phải khi đo, vẽ | Kết thúc phép đo, khép nét |
| Enter khi tách, gộp | Lưu |

## 4. Chức năng bản đồ

### Nạp tờ BĐĐC

**Bản đồ → Nạp tờ BĐĐC**

1. Bấm **Chọn file DGN** rồi chọn file. Web tự đọc file GTP cùng tên trong thư mục đó và điền thông tin.
2. Lần đầu với mỗi thư mục, trình duyệt mở thêm hộp chọn thư mục: bấm **Select Folder** (Chọn thư mục) rồi cho phép. Nếu hộp này không hiện hoặc lỡ bấm huỷ thì bấm **Cho phép đọc file GTP**. Chọn thư mục mẹ thì các thư mục con bên trong dùng được luôn. Lần sau trình duyệt có thể hỏi lại một lần, chọn cho phép mỗi lần truy cập thì không hỏi nữa.
3. Mã xã, tên xã tự điền từ GTP. Tỉnh, thành phố tự điền theo mã xã (34 tỉnh thành mới). Không có GTP thì nhập mã xã.
4. Bấm **Nạp**.

Tự tìm GTP chỉ có trên Chrome, Edge của máy tính, mở web bằng https hoặc 127.0.0.1. Nơi khác thì giữ Ctrl để chọn cả hai file cùng lúc.

Số tờ tự nhận từ file. Kiểm tra kỹ mã xã, vì nhập sai sẽ tạo ra một tờ khác. Nạp lại một tờ thì các thửa đã kê khai được giữ nguyên.

Tờ đã có dữ liệu mà Nhân viên nạp lại thì tên chủ, địa chỉ, loại đất và diện tích của thửa cũ không đổi, thửa mới chỉ có số thửa và diện tích. Muốn cập nhật theo nhãn trong file, Đội trưởng hoặc Admin nạp lại.

### Mở tờ khác

- **Hệ thống → Chọn đơn vị hành chính**: chọn Tỉnh, Xã, Tờ.
- **Bản đồ → Quản lý bản đồ**: danh sách tờ, người nạp, ngày nạp. Bấm **Mở**. Admin có thêm nút **Xoá**, nút này chỉ ẩn tờ và vẫn giữ dữ liệu kê khai.

### Lớp bản đồ (bên phải)

Bảng chia ba khung. Khung trên ghi tờ đang mở, điểm mia và bản đồ ốp. Khung dưới là các lớp phụ trợ. Hai khung này đứng yên, lăn chuột chỉ cuộn danh sách level ở giữa.

- Bật, tắt từng level. Nháy đúp một level để đặt làm active.
- Bấm **chuột phải** trong bảng để bật hoặc tắt tất cả level.
- Bấm nút mũi tên ở đầu bảng để thu gọn.
- Tô màu theo trạng thái duyệt. Mặc định tắt.
- Tô màu thửa theo loại đất, dùng bảng màu hiện trạng HTSDD của phần mềm gốc.
- Hiện tên người kê khai.
- Nền đen như V8i. Mặc định bật.

Kiểu nét, tỷ lệ nét, lực nét, màu, cell và thứ tự đè nhau vẽ theo MicroStation V8i. Web luôn hiện kiểu nét, kể cả khi file tắt mục Line Styles trong View Attributes. Web chưa vẽ đường kích thước (dimension), tag và ký hiệu đường sắt của thư viện HT2015.

Thêm thư viện kiểu nét mới vào V8i thì chạy lại `node tools/tao-kieu-net.mjs` trong thư mục worksite rồi build lại web.

Chữ giữ kích thước thật trên bản đồ nên phóng to thì chữ to theo.

### Nạp điểm mia

**Bản đồ → Nạp điểm mia**: chọn một hay nhiều file đi đo về. Nhận CSV, TXT và Excel (.xlsx). File .xls đời cũ thì mở bằng Excel, lưu lại thành .xlsx.

Mỗi dòng gồm tên điểm, X, Y, độ cao, mã, ví dụ `1,1738471.584,552728.470,35.403,r`. Dòng không có toạ độ đúng (ví dụ 0,0,0) bị bỏ qua và báo số lượng. Excel không có cột tên điểm thì web đánh số từ 1.

Điểm hiện chấm vàng kèm tên. Chỗ dày thì tên chồng nhau được ẩn bớt, phóng to để hiện đủ. Khi đo, vẽ hoặc tách thửa, con trỏ bắt vào điểm mia trước.

Mục **Điểm mia** ở đầu bảng lớp để bật tắt, gỡ từng file, hoặc bấm **Tới** để đưa bản đồ tới các điểm. File lưu trên máy chủ theo tờ, lần sau mở lại vẫn còn. File bạn nạp thì tự bật, file người khác nạp thì tắt sẵn. Người nạp, Đội trưởng và Admin gỡ được file.

### Vẽ từ điểm mia

Bấm **Vẽ** ở góc trên bên phải bản đồ, hoặc phím **V**.

1. Chọn **Thửa mới** (vùng khép kín) hoặc **Nét vẽ** (đường).
2. Nối điểm bằng một trong hai cách, dùng xen kẽ được:
   - Bấm lần lượt các điểm trên bản đồ. Con trỏ tự bắt vào điểm mia, đỉnh và ranh.
   - Gõ tên điểm, ví dụ `1-2-3-7-1`, rồi bấm **Nối**. Nhiều file trùng tên điểm thì web chọn điểm gần nhất và báo để bạn kiểm tra.
3. Khép nét bằng Enter, chuột phải hoặc bấm lại điểm đầu.
4. Nhập số thửa, loại đất, ghi chú nếu cần. Để trống số thửa thì web tự cấp số tiếp theo.
5. Bấm **Lưu** hoặc Ctrl+S. Nét chờ duyệt vẽ nét đứt, duyệt rồi thành nét liền.

Thửa mới đè lên thửa có sẵn thì bảng hiện chữ đỏ và hỏi lại khi lưu. Ranh tự cắt nhau thì không lưu được. Sau khi duyệt, thửa mới vào bảng thuộc tính và kê khai như thửa khác. Vẽ sai thì huỷ ở **Lịch sử biến động** rồi vẽ lại, web chưa sửa được nét đã lưu.

### Ốp bản đồ phụ

**Bản đồ → Ốp bản đồ phụ**: hộp chọn file của máy mở ra ngay, chọn một hay nhiều file DGN để xem chồng lên tờ đang mở. File chỉ đọc trên máy bạn, không lưu lên máy chủ.

Bản đồ ốp nằm trên cùng của bảng lớp. Ở đó bạn bật tắt, khoá, gỡ từng bản đồ. Level của bản đồ ốp nằm ở đầu khung giữa, bấm tiêu đề để thu gọn. Bấm chuột phải trong mục đó để bật hoặc tắt tất cả level của bản đồ ốp. Đổi tờ thì bản đồ ốp vẫn giữ, tải lại trang thì phải ốp lại.

### Ảnh vệ tinh

**Công cụ → Ảnh vệ tinh**: nhập kinh tuyến trục VN-2000 của tỉnh (ví dụ 107.75), bật ảnh, chỉnh độ đậm. Cần có Internet. Ảnh lệch nhiều thường do nhập sai kinh tuyến.

### Đo khoảng cách, diện tích, góc

Bấm **Đo** ở góc trên bên phải bản đồ, hoặc phím **M**.

- **Khoảng cách**: bấm từng điểm. Bảng hiện tổng chiều dài, cạnh cuối và phương vị cạnh cuối, tính từ hướng Bắc theo chiều kim đồng hồ.
- **Diện tích**: bấm các góc của vùng. Kết thúc bằng Enter, chuột phải hoặc bấm lại điểm đầu.
- **Góc**: bấm ba điểm, điểm thứ hai là đỉnh góc.

Chiều dài từng cạnh và diện tích hiện ngay khi rê chuột. Đo chỉ để xem, không lưu vào dữ liệu.

### Chuyển đổi file

**Công cụ → Chuyển đổi file**. File được xử lý ngay trên trình duyệt, không gửi lên máy chủ.

| Việc | Ai dùng |
|---|---|
| Tờ đang mở sang Excel, DXF, GeoJSON, KML | Đội trưởng, Admin |
| File DGN trên máy sang DXF | Mọi người |
| Nhiều ảnh sang một file PDF | Mọi người |

GeoJSON và KML cần kinh tuyến trục của tỉnh để đổi sang kinh độ, vĩ độ. Số định danh và điện thoại chỉ có trong file khi đánh dấu **Kèm số định danh và điện thoại**.

## 5. Kê khai

### Sửa ngay trên thẻ thửa (Nhân viên, Admin)

1. Bấm vào thửa trên bản đồ.
2. Bấm **Sửa**, sửa thông tin rồi bấm **Lưu**. Thửa chuyển sang Chờ duyệt.

Trên thẻ còn có nút **Quét CCCD** và **Quét GCN**, số thửa điền sẵn. Thửa đã duyệt thì phải mở lại mới sửa được.

### Sửa trên bảng thuộc tính (Nhân viên, Admin)

1. Bấm **Mở khoá**.
2. Sửa tên chủ, số định danh, điện thoại, loại đất, địa chỉ. Đánh dấu Cấp mới hoặc Cấp đổi.
3. Bấm **Lưu**. Các thửa vừa sửa chuyển sang Chờ duyệt.

Nếu thửa đã có người khác kê khai, web hỏi lại trước khi lưu. Nếu người khác vừa sửa cùng thửa đó, web báo lỗi để bạn không ghi đè.

Đóng tab khi còn sửa chưa lưu thì trình duyệt hỏi lại.

Tìm thửa: gõ số thửa, tên chủ, số định danh hoặc số điện thoại vào ô tìm, hoặc bấm **Lọc** để lọc theo từng cột. Bấm một dòng thì bản đồ chạy tới thửa đó. Bấm một thửa trên bản đồ thì bảng cuộn tới dòng của thửa.

### Quét OCR

Menu **Quét OCR** có năm mục. **Quét** dùng camera của máy, **Đọc** dùng ảnh có sẵn. Ảnh được xử lý ngay trên trình duyệt, không gửi đi đâu.

**Quét CCCD, Đọc CCCD**

1. Nhập số thửa.
2. Chụp hoặc chọn ảnh mặt trước, mặt sau.
3. So lại họ tên, số căn cước, địa chỉ.
4. Bấm **Ghi vào thửa**.

Web đọc mã QR trước, không có thì đọc chữ.

**Quét GCN, Đọc GCN**

1. Chụp hoặc chọn một hay nhiều trang.
2. Xem phần thông tin đọc được. Web cảnh báo nếu số tờ hoặc số thửa trên giấy khác với thửa đang ghi.
3. Sửa lại cho đúng rồi bấm **Ghi vào thửa**. Ô để trống thì dữ liệu cũ giữ nguyên.
4. Sang giấy khác thì bấm **Đọc giấy khác**.

Chữ in đọc được tốt. Chữ viết tay thường sai.

**Đọc bảng toạ độ**

1. Chọn ảnh bảng liệt kê toạ độ góc ranh (VN-2000, X là Bắc, Y là Đông).
2. So từng số với ảnh. Dòng vàng là dòng máy chưa chắc.
3. Bấm **Vẽ lên bản đồ** để xem ranh nằm trên thửa nào, hoặc **Tải CSV**.
4. Bấm **Xoá ranh toạ độ** trên bản đồ để bỏ ranh vừa vẽ. Ranh này chỉ để xem, không lưu.

### Quét giấy tờ bằng điện thoại

1. Điện thoại dùng cùng mạng Wi-Fi, mở `<địa chỉ web>/quet` và đăng nhập.
2. Nhập số tờ, số thửa.
3. Chụp mặt trước, mặt sau. Đặt thẻ trên nền tối, đủ sáng, không loá.
4. So lại thông tin rồi bấm **Ghi vào thửa**.

Không đọc được thì chụp gần riêng mã QR, cho mã chiếm khoảng nửa khung hình.

Muốn đọc sổ đỏ thì bấm thẻ **Sổ đỏ (GCN)** ở đầu trang.

## 6. Biến động thửa

### Tách thửa

1. **Công cụ → Tách thửa**, bấm vào thửa cần tách.
2. Bấm các điểm để vẽ đường cắt. Hai đầu đường cắt phải thò ra ngoài ranh.
3. Đường cắt qua hết thửa thì hai mảnh tự hiện. Bấm vào mảnh muốn giữ số cũ.
4. Bấm **Lưu**.

Chọn thửa xong, bản đồ tự phóng to vào thửa đó.

Ô **Bắt điểm** giúp bắt đúng đỉnh, trung điểm, giao điểm hoặc chân vuông góc. Mặc định là **Tự động**: ưu tiên đỉnh, rồi giao điểm, trung điểm, vuông góc, điểm trên cạnh. Ô vuông vàng cho biết điểm sẽ bắt được và kiểu bắt.

### Gộp thửa

**Công cụ → Gộp thửa**, bấm các thửa chung cạnh. Từ 2 thửa trở lên thì ranh gộp tự hiện, bấm **Lưu**. Thửa gộp giữ số nhỏ nhất.

### Lịch sử biến động

**Công cụ → Lịch sử biến động** chia theo từng loại: **Tách thửa**, **Gộp thửa**, **Kê khai thửa**, **Vẽ mới** (thửa mới và nét vẽ). Số trong ngoặc là tổng số lần, số nền vàng là số lần chờ duyệt. Lọc được theo trạng thái và theo người làm.

**Kê khai thửa** ghi mỗi lần lưu: ai lưu, lúc nào, đã nhập những mục nào, được duyệt hay bị trả lại. Bấm **Chi tiết** để xem giá trị cũ và mới. Duyệt kê khai ở **Bảng duyệt → Hàng chờ**.

Với tách, gộp và vẽ mới, sau khi lưu thì người tạo, Đội trưởng và Admin thấy ranh mới ở trạng thái Chờ duyệt. Người khác thấy sau khi được duyệt.

- **Duyệt**: Đội trưởng, Admin.
- **Huỷ**: trả về ranh cũ. Người tạo huỷ được khi còn chờ duyệt. Không huỷ được nếu thửa mới đã có dữ liệu hoặc có biến động sau liên quan.
- **Xoá**: ẩn biến động đã huỷ khỏi danh sách.

## 7. Duyệt (Đội trưởng, Admin)

Đội trưởng vào là thấy Bảng duyệt. Admin mở bằng **Hệ thống → Bảng duyệt và tổng hợp**.

- **Hàng chờ**: bấm thửa để xem trên bản đồ, rồi **Duyệt** hoặc chọn, nhập lý do và **Trả lại**. Xong một thửa thì tự sang thửa chờ kế tiếp.
- **Biến động**: duyệt hoặc huỷ các lần tách, gộp, thửa mới và nét vẽ. Thửa mới đè lên thửa khác có dòng đỏ ghi rõ số thửa.
- **Duyệt tất cả**: thửa vừa bị người khác sửa sẽ được chừa lại để xem.
- Duyệt ngay trên bản đồ: bấm thửa đang chờ, dùng nút trong thẻ thông tin.
- **Tổng hợp**: số thửa mỗi người kê khai, chờ, đã duyệt, bị trả lại, và hoạt động gần đây. Bấm **Báo cáo công việc** để xem dạng bảng, hoặc **Xuất tóm tắt (CSV)**.

### Báo cáo công việc

Mở bằng **Hệ thống → Báo cáo công việc**, nút **Báo cáo công việc** ở **Bảng duyệt → Tổng hợp**, hoặc nút **Xem bảng** ở Lịch sử biến động. Admin có thêm ở **Nhật ký → Báo cáo công việc**.

- Năm bảng: **Tổng hợp** theo người, **Tách thửa**, **Gộp thửa**, **Kê khai thửa**, **Vẽ mới**.
- Lọc theo tờ (hoặc tất cả các tờ), người làm, từ ngày đến ngày. Bấm tiêu đề cột để sắp xếp.
- **Xuất Excel**: tải file .xlsx gồm năm trang theo đúng tờ, người và ngày đang lọc. Chữ gõ ở ô tìm không ảnh hưởng tới file xuất.

### Mở lại thửa đã duyệt

Bấm vào thửa trên bản đồ, nhập lý do, bấm **Mở lại**. Thửa chuyển sang Trả lại, nhân viên sửa và lưu rồi duyệt lại. Lịch sử ghi người mở và lý do.

### Xoá và khôi phục thửa

Chọn thửa trong bảng, bấm **Xoá thửa**. Khôi phục ở **Công cụ → Thửa đã xoá**. Thửa đang có biến động phải huỷ biến động trước.

## 8. Xuất dữ liệu

| Cần gì | Vào đâu | Ai |
|---|---|---|
| File DGN có nhãn chủ, ranh thửa mới và ranh tách, gộp đã duyệt | Bản đồ → Xuất bản đồ kê khai | Đội trưởng, Admin |
| Báo cáo công việc (Excel) | Hệ thống → Báo cáo công việc | Đội trưởng, Admin |
| Báo cáo tóm tắt và danh sách thửa (CSV) | Bảng duyệt → Tổng hợp | Đội trưởng, Admin |
| Lịch sử kê khai (toàn bộ, hoặc thửa bị nhiều người sửa) | Hệ thống → Xuất lịch sử kê khai | Tất cả |
| Nhật ký hệ thống | Trang Admin → Nhật ký → Hệ thống | Admin |

Xuất DGN: chọn level lưu nhãn (mặc định 60). File gốc không bị sửa. Nét vẽ (đường) chưa ghi ra DGN. Mặc định đặt nhãn cho mọi thửa, kể cả thửa chưa duyệt. Xuất bản chính thức thì đánh dấu **Chỉ đặt nhãn cho thửa đã duyệt**. File CSV mở được bằng Excel.

## 9. Trang Admin

Admin vào trang quản trị trước. Bấm **Kê khai** trên thanh trên để làm việc với bản đồ.

| Tab | Dùng để |
|---|---|
| Tổng quan | Số tài khoản theo vai trò, số thửa theo trạng thái và kê khai theo người của tờ đang mở |
| Tài khoản | Tạo, đổi vai trò, khoá, mở khoá, đặt lại mật khẩu. Không tự khoá hoặc đổi vai trò của mình |
| Tờ bản đồ | Mọi lần nạp: bản đang dùng, bản cũ, bản đã ẩn |
| Nhật ký | Báo cáo công việc, nhật ký kê khai của tờ đang mở, nhật ký hệ thống, lọc theo người, xuất CSV |

Mỗi tab là bảng kiểu Excel: bấm tiêu đề cột để sắp xếp, gõ vào ô tìm để lọc dòng. Tạo tài khoản bằng nút **+ Tạo tài khoản** ở góc trên bảng.

Tên đăng nhập gồm 3 đến 64 ký tự: chữ thường, số, dấu chấm, gạch dưới. Mật khẩu theo đúng luật ở mục 2.

## 10. Cài đặt (cho người quản trị máy chủ)

Cần: Windows, .NET 10 SDK, SQL Server Express, Node.js. Lệnh chạy backend nằm trong `README.md` của gói mã nguồn, cách chạy HTTPS nằm trong `frontend/README.md`.

- Tạo CSDL SQL Server, chuyển dữ liệu và sao lưu: xem `database/README.md`.
- Lần đầu đặt `KKDK_ADMIN_USER`, `KKDK_ADMIN_PASS` để tạo tài khoản Admin.
- Chạy thật thì dùng HTTPS, không dùng `npm run dev`.
- Điện thoại không vào được thì kiểm tra cùng Wi-Fi và tường lửa Windows.
- Sao lưu định kỳ cả hai: CSDL SQL Server và thư mục `KKDK_DATA` (file bản đồ, ảnh đại diện).

## 11. Lỗi thường gặp

| Thông báo hoặc hiện tượng | Cách xử lý |
|---|---|
| Thửa này vừa được người khác sửa | Web tự tải nội dung mới. Xem lại rồi lưu hoặc duyệt lần nữa |
| Thửa đã được duyệt, không sửa nữa | Nhờ Đội trưởng hoặc Admin mở lại thửa |
| Bị khoá đăng nhập | Đợi 15 phút hoặc nhờ Admin đặt lại mật khẩu |
| Tách thửa không xem trước được | Kéo hai đầu đường cắt ra ngoài ranh |
| Không đọc được căn cước | Chụp rõ, không loá, hoặc chụp gần mã QR |
| Ảnh vệ tinh lệch | Kiểm tra kinh tuyến trục của tỉnh |
| Nút Mở khoá bị mờ | Vai trò Đội trưởng không sửa trên bảng |

## 12. Hướng cải thiện sau này

### Nên làm trước

| Việc | Lý do |
|---|---|
| Mở thử file DGN xuất ra bằng MicroStation | Chưa kiểm chứng trên MicroStation |
| Thử với căn cước và sổ đỏ thật | Chưa đo được độ đọc đúng |
| Chứng chỉ HTTPS thật, chạy như dịch vụ Windows | Hết cảnh báo trên điện thoại, tự chạy khi bật máy |
| Tự sao lưu CSDL và file bản đồ hằng ngày | Hiện phải sao lưu tay |
| Đưa mã nguồn vào git, viết kiểm thử tự động | Dễ xem thay đổi và quay lại bản cũ |

### Nên có thêm

| Việc | Lợi ích |
|---|---|
| Tìm chủ sử dụng, số định danh trên mọi tờ | Hiện chỉ lọc trong tờ đang mở |
| Bảng tiến độ toàn xã, toàn tỉnh | Hiện chỉ có số liệu của tờ đang mở |
| Gửi ảnh và file trong khung chat | Hiện chỉ gửi được chữ |
| Xuất Excel, Word theo mẫu đơn đăng ký | Hiện Excel mới là bảng thửa, chưa theo mẫu đơn |
| Chèn ảnh UAV | Nút đã có nhưng chưa dùng được |
| Hiện lại tờ đã ẩn bằng một nút | Hiện phải nạp lại file |
| Khoá API chính thức cho ảnh Google | Cách tải ảnh hiện tại có thể trái điều khoản của Google |

## 13. Nối vẽ bản đồ

Bấm nút vàng **Nối vẽ** trên thanh đầu trang để sang trang riêng. Đăng nhập dùng chung.

### Tạo bản và nối ranh

1. Bấm **Tạo bản nối vẽ**, chọn tỉnh và xã, rồi giữ Ctrl để chọn cả file CSV và HTML đi đo về.
2. Bấm **Phun điểm**. Web đọc số seri máy và ngày đo trong file HTML, rồi đặt tên file.
3. Chọn loại ranh: thửa màu 0, giao thông màu 6, thuỷ hệ màu 2. Tất cả nằm ở level 10.
4. Bấm từng điểm để nối, bấm lại điểm đầu để khép thửa, chuột phải để kết thúc nét.
5. **Nối ranh nhà** vẽ nét đứt. Khép xong web hỏi ký hiệu nhà. Nhà không tính vào diện tích.
6. **Nhãn quy chủ** có 5 dòng, đặt trong thửa đã khép. Loại đất và tên chủ bắt buộc. Số điện thoại bỏ trống được, nếu ghi thì phải đủ 10 số. Cỡ chữ để **Tự vừa thửa** thì rê nhãn vào thửa nào, nhãn co giãn vừa thửa đó và né ranh nhà; sau này sửa ranh thì cỡ nhãn tự đổi theo. Mỗi thửa chỉ đặt một nhãn. Nút **Vệ tinh** trên khung nhìn bật ảnh vệ tinh, kinh tuyến trục lấy sẵn trong file HTML; **Chỉnh ảnh** để đổi độ đậm.

Nét vẽ tự lưu. **Tổng diện tích đã đo** ở góc trên cộng các thửa đã khép.

### Ốp bản cũ và xuất

- **Ốp bản cũ** hiện bản đo ngày khác cùng xã bằng màu xám. Bắt điểm được, không sửa được.
- **Xuất bản đồ** tải ZIP gồm CSV, HTML và DGN. Nếu đang ốp bản cũ, anh chị chọn thêm được một DGN gộp các ngày.

### Các kho

| Kho | Ai thấy | Giữ bao lâu |
|---|---|---|
| Kho của tôi | Người đo | Nhân viên: 7 ngày kể từ lúc nạp. Đội trưởng, Admin: không thời hạn |
| Kho xã | Đội trưởng được gán xã, Admin | Không thời hạn, mỗi xã 5 GB |

- Admin mở **Kho xã** là thấy tổng của tất cả các xã, bảng tổng hợp từng xã và mọi bản đo. Bấm **Xem xã** để xem riêng một xã. **Tải tất cả các xã** gói mọi bản vào `TatCaCacXa.zip`, mỗi xã một thư mục.
- ZIP tải từ Kho xã đặt tên theo xã và đội trưởng nhận xã, ví dụ `XaAVUONG_NguyenVanAn.zip`. Tải riêng một bản thì thêm ngày đo và tài khoản ở cuối.
- Kho xã đạt 80, 90 và 100% thì web báo ở chuông. Web vẫn nhận file và không tự xoá.
- Admin vào **Gán xã** để giao xã cho đội trưởng. Một đội trưởng nhận được nhiều xã.
- Xoá một bản đo thì bản đó mất khỏi cả kho của nhân viên và kho xã.
