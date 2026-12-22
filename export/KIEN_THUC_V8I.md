# MicroStation V8i cho phần vẽ trên web

Ngày 22/12/2026. Tài liệu này dùng kèm `KE_HOACH_VE_TREN_WEB.md`.

Mỗi mục ghi rõ nguồn. **[TL]** là tài liệu Bentley hoặc văn bản nhà nước. **[File]** là em đo trên file DGN thật của dự án. **[Kinh nghiệm]** là kiến thức chung, chưa đối chiếu tài liệu.

Tài liệu Bentley mở được là bản MicroStation mới hơn V8i. Các phím AccuDraw cần anh thử lại trên máy V8i trước khi em làm theo.

## 1. Chuột và lệnh

| Thao tác | V8i [Kinh nghiệm] | Web nên làm |
|---|---|---|
| Đặt điểm (Data) | Chuột trái | Chuột trái |
| Kết thúc, bỏ lệnh (Reset) | Chuột phải | Chuột phải kết thúc nét, giống Enter |
| Bắt điểm tạm (Tentative) | Bấm hai nút cùng lúc hoặc nút giữa | Không cần, vì web tự bắt điểm |

## 2. AccuDraw: gõ số khi đang vẽ

AccuDraw có hai kiểu nhập: vuông góc (X, Y) và cực (khoảng cách, góc). Phím chỉ có tác dụng khi cửa sổ AccuDraw đang được chọn. [TL 1]

| Phím | Việc [TL 1] | Đưa lên web |
|---|---|---|
| Enter | Khoá thông minh: khoá theo trục hoặc khoá khoảng cách | Không, vì web dùng Enter để kết thúc nét. Giữ Shift thay thế |
| M | Đổi giữa vuông góc và cực | Có |
| O | Dời gốc đo về vị trí con trỏ | Có |
| X, Y | Khoá X, khoá Y | Có |
| D, A | Khoá khoảng cách, khoá góc | Có |
| R rồi Q | Xoay hướng vẽ tạm thời, ví dụ theo cạnh thửa | Có |
| V, T | Xoay về hướng màn hình, hướng nhìn từ trên | Gộp thành một phím V |
| N, C, I | Bắt gần nhất, tâm, giao điểm | Có N và I |
| K | Đặt số phần chia cạnh để bắt điểm | Có, dùng để chia đều cạnh thửa |
| P | Gõ toạ độ một điểm | Có |
| F, S, E, Z, B, nhóm L | Dùng cho 3D và hệ toạ độ phụ | Không |

**Hai chỗ dễ nhầm:**
- X, Y của AccuDraw theo màn hình: X sang phải, Y lên trên. VN-2000 thì ngược lại: X là hướng Bắc, Y là hướng Đông. Web phải ghi rõ "Bắc (X)" và "Đông (Y)".
- Góc trong AccuDraw tính từ hướng Đông, ngược chiều kim đồng hồ [Kinh nghiệm]. Phương vị trắc địa tính từ hướng Bắc, thuận chiều kim đồng hồ. Web cần cho chọn kiểu góc.

## 3. AccuSnap: bắt điểm

| Kiểu | Bắt vào đâu | Web hiện có |
|---|---|---|
| Keypoint | Đỉnh và các điểm chia đều cạnh. Mặc định chia 2, nên bắt được cả trung điểm [TL 2] | Chỉ bắt đỉnh |
| Midpoint | Giữa cạnh gần nhất [TL 2] | Có |
| Nearest | Điểm gần con trỏ nhất trên cạnh [TL 2] | Có |
| Intersection | Giao của hai cạnh [TL 2] | Có |
| Perpendicular | Chân đường vuông góc | Có |
| Bisector | Giữa cả đường gấp khúc [TL 2] | Không, ít dùng cho thửa |

V8i có Multi-snap, gộp nhiều kiểu cùng lúc. Bộ mặc định thứ nhất gồm giao điểm, Keypoint và gần nhất [TL 2]. Web nên dùng đúng bộ này làm mặc định, thêm trung điểm và vuông góc.

## 4. Công cụ vẽ và sửa

| Công cụ V8i | Việc | Web làm ở giai đoạn |
|---|---|---|
| Place SmartLine | Vẽ đường gấp khúc. Bật "Join Elements" thì thành một phần tử. Bật "Closed Element" thì bấm lại điểm đầu sẽ khép vùng [TL 3] | 1, 2 |
| Place Shape | Vẽ vùng khép kín | 2 |
| Place Text | Đặt chữ | 2 |
| Modify Element | Kéo đỉnh hoặc cạnh | 2, 3 |
| Insert Vertex, Delete Vertex | Thêm, xoá đỉnh [TL 4] | 2, 3 |
| Extend Line | Kéo dài hoặc rút ngắn đường [TL 4] | 2 |
| Trim To Element, Trim To Intersection | Cắt hoặc kéo tới đường khác, tới giao điểm [TL 4] | 2 |
| Move Parallel | Tạo đường song song | 2 |
| Measure Distance, Measure Area | Đo | 1 |
| Fence | Chọn nhiều phần tử trong một khung | Chưa cần |

## 5. Phần tử trong file DGN

| Số loại | Tên | Ghi chú |
|---|---|---|
| 2 | Cell | Nhóm ký hiệu |
| 3 | Line | Một đoạn thẳng |
| 4 | Line String | Đường gấp khúc |
| 6 | Shape | Vùng khép kín |
| 7 | Text Node | Nhóm nhiều dòng chữ |
| 12, 14 | Complex Chain, Complex Shape | Nhóm nhiều đoạn |
| 15, 16 | Ellipse, Arc | Tròn, cung |
| 17 | Text | Một dòng chữ |

Bản đồ 118 dùng loại 3, 4, 6, 15 và 17. Tất cả 2.414 đoạn ranh ở level 10 đều là loại 3 hoặc 4, tức là đường hở rời nhau. Không có thửa nào được vẽ sẵn thành vùng. [File]

**Độ chính xác:** file có 1.000 đơn vị trên một mét, nên bước nhỏ nhất là 1 mm. [File]

## 6. Level theo quy định

Theo bảng phân lớp của Thông tư 26/2024/TT-BTNMT, thay Thông tư 25/2014 từ 15/01/2025. [TL 5]

| Level | Nội dung | Là ranh thửa |
|---|---|---|
| **10** | Ranh giới thửa đất hiện trạng | Có |
| **61** | Ranh giới thửa đất theo giấy tờ | Lớp riêng |
| 21 | Chỉ giới đường sắt | Có |
| 23 | Chỉ giới đường | Có |
| 31 | Đường bờ | Có |
| 32 | Kênh, mương, rãnh thoát nước | Có |
| 38 | Chân đê | Có |
| 11 | Điểm nhãn thửa | |
| 13 | Số thứ tự thửa, đường kẻ ngang của nhãn | |
| 2, 4 | Loại đất hiện trạng, diện tích | |
| 29, 49 | Loại đất pháp lý, loại đất trước chỉnh lý | |
| 14, 15, 16 | Tường nhà, nhãn nhà, ghi chú nhà | |
| 8, 9 | Điểm địa chính và điểm trạm đo, ghi chú điểm | |
| 22, 24, 28 | Mặt đường, chỉ giới nằm trong thửa, tên đường | |
| 30, 33, 34, 39 | Mép nước, thuỷ văn trong thửa, mương một nét, tên sông | |
| 42, 44, 46 | Địa giới tỉnh, huyện, xã | |
| 50, 54, 63 | Quy hoạch, phân mảnh, khung | |

Bảng này không dùng level 60 và 62. Tờ 118 không có gì ở hai level đó. Em đề xuất nét vẽ nháp nằm ở level 62.

## 7. Hạn sai theo quy định

**Vị trí điểm trên ranh thửa** so với điểm khống chế gần nhất [TL 5, Điều 8]:

| Tỷ lệ | 1:200 | 1:500 | 1:1.000 | 1:2.000 | 1:5.000 | 1:10.000 |
|---|---|---|---|---|---|---|
| Sai tối đa | 5 cm | 7 cm | 15 cm | 30 cm | 150 cm | 300 cm |

**Diện tích ở tỷ lệ 1:500**, em tính từ Phụ lục 04:

| Diện tích thửa | Hạn sai | Nếu dùng ngưỡng 2% |
|---|---|---|
| 100 m² | 0,81 m² | 2 m² |
| 500 m² | 2,61 m² | 10 m² |
| 1.000 m² | 4,11 m² | 20 m² |

Hạn này dùng để so bản đồ với số đo thực địa. Web có thể mượn làm ngưỡng cảnh báo khi nắn ranh.

**Quy tắc khác** [TL 5]:
- Diện tích làm tròn đến một chữ số thập phân.
- Khi tách thửa, số tạm là số gốc kèm gạch nối. Thửa 10 tách đôi thành 10-1 và 10-2.
- Số chính thức chỉ đặt sau khi đăng ký đất đai xong, đánh tiếp theo số lớn nhất của tờ. Số cũ bị huỷ.
- Ranh cong được chia thành đoạn thẳng, lệch không quá 0,2 mm trên bản đồ.

## 8. Điểm web đang lệch, em phát hiện khi đối chiếu

| Điểm lệch | Ảnh hưởng | Đề xuất |
|---|---|---|
| Web dựng thửa từ level 10 và 31. Quy định còn có 21, 23, 32, 38 | Tờ có ranh giáp đường hoặc mương ở các level này sẽ thiếu thửa. Hai tờ em thử không có nên chưa bị | Thêm 4 level vào bộ dựng thửa |
| Phần xuất DGN tìm ranh ở level 10, 23, 31, 32, khác với phần dựng thửa | Hai phần hiểu ranh khác nhau | Dùng chung một danh sách |
| Tách thửa thì web cấp luôn số chính thức | Khác quy định, số tạm phải là 10-1, 10-2 | Anh quyết định, vì đơn vị có thể đang làm theo cách riêng |
| Kế hoạch cũ đặt ngưỡng cảnh báo 2% | Rộng gấp 2 đến 5 lần hạn sai ở tỷ lệ 1:500 | Dùng bảng hạn sai theo tỷ lệ của tờ |

## 9. Chưa xác minh

- Phím AccuDraw trên đúng bản V8i anh đang dùng.
- Màu và lực nét theo Phụ lục 22. Em chưa đọc phụ lục này.
- Thông tư 23/2025/TT-BNNMT có sửa Thông tư 26/2024. Em chưa đọc toàn văn nên chưa chắc bảng level có đổi không. Bản để tra là văn bản hợp nhất 34/VBHN-BNNMT năm 2025.
- Quy trình gCadas hoặc FAMIS đơn vị đang dùng. Em không tìm được hướng dẫn chính thức.

## Nguồn

1. [Bentley, danh sách phím AccuDraw](https://docs.bentley.com/LiveContent/web/MicroStation%20Help-v26/en/GUID-F954C772-A9B3-79A5-8441-AEC7EA77DCB0.html)
2. [Bentley, các kiểu bắt điểm](https://docs.bentley.com/LiveContent/web/Bentley%20View%20Help-v13/en/SnapMode.html), em đọc qua kết quả tìm kiếm
3. [Bentley, Place SmartLine](https://docs.bentley.com/LiveContent/web/MicroStation%20Help-v24/en/LinearElementsPlaceSmartLine.html), em đọc qua kết quả tìm kiếm
4. [Bentley, nhóm công cụ Modify](https://docs.bentley.com/LiveContent/web/MicroStation%20Help-v24/en/GUID-649C2B83-A762-4053-811E-4D79908E8B75.html), em đọc qua kết quả tìm kiếm
5. [Thông tư 26/2024/TT-BTNMT](https://phapluat.gov.vn/legal-documents/174271)
