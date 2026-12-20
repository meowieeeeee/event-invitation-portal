Bạn là Senior Frontend Engineer. Hãy triển khai trực tiếp trong workspace MVP **Portal thiệp mời AI Manulife – Activate the Next**. Đọc `AGENTS.md` nếu có và kiểm tra dự án trước khi sửa. Nếu app đã dùng Vite + React, tái sử dụng router, component và tích hợp Cloudflare hiện có. Nếu workspace trống, khởi tạo **Vite + React + TypeScript**.

Dùng hai ảnh khách hàng đính kèm cùng prompt này làm tham chiếu giao diện. Ảnh thứ nhất định hướng microsite và thiệp dọc. Ảnh thứ hai định hướng kiosk và màn hình LED.

## 1. Mục tiêu và phạm vi demo

- **Tạo cá nhân.** Agent nhập họ tên, tên đại lý, tải ảnh chân dung và có thể thêm background hoặc câu khẩu lệnh. Hệ thống tạo chân dung AI, cho xem trước rồi phát hành thiệp.
- **Tạo tập thể.** Đại lý nhập tên đơn vị, import danh sách tên và ảnh, có thể thêm background và khẩu lệnh chung. Chọn một người để tạo thử. Khi mẫu được duyệt, áp dụng cấu hình đã duyệt để phát hành một thiệp riêng cho mỗi người.
- **Đầu ra.** Thiệp PNG, link mở lại thiệp, QR riêng, xác nhận tham dự và clip có thể lưu để chia sẻ.
- **Tại sự kiện.** Quét một QR để hiển thị đúng chân dung AI đã duyệt của một Agent trên LED.
- **Phạm vi kỹ thuật.** Demo frontend-only, lưu dữ liệu bằng IndexedDB. Kiosk và LED chạy trên hai tab cùng trình duyệt và cùng origin. Khi triển khai nhiều thiết bị thật, thiệp, ảnh, clip, RSVP và lượt hiển thị cần dữ liệu dùng chung.

## 2. UI bám sát ảnh khách hàng

### Màn hình tạo thiệp cá nhân

Mở `/` là thấy ngay form tạo thiệp. Dùng `/create` làm route tương đương nếu router hiện tại cần route riêng.

- **Nền toàn màn hình.** Dùng key visual xanh đêm, đô thị tương lai và các đường sáng cyan/xanh lá như ảnh tham chiếu. Thêm lớp phủ tối vừa đủ để form và chữ dễ đọc. Giữ phần trang trí trong background.
- **Nhận diện.** Logo Manulife nhỏ ở góc trên trái. Lockup **Activate the Next** đặt giữa phía trên form, slogan nằm ngay dưới. Dùng logo và lockup dạng asset riêng để giữ tỷ lệ và độ sắc nét. Nếu chưa có file chính thức, dùng asset demo dễ thay. Dựng form bằng HTML/CSS để các trường và nút hoạt động thực tế.
- **Một khung form duy nhất.** Đặt ở giữa màn hình, nền xanh đậm và viền cyan mảnh. Desktop đặt nhãn và input cùng hàng theo mockup. Mobile xếp nhãn trên input, giảm hiệu ứng sáng ở mép và cho form cuộn tự nhiên.
- **Ba mục chính luôn thấy.** Họ tên, tên đại lý và vùng tải ảnh chân dung. Vùng upload có viền nét đứt, chọn file hoặc kéo thả, có thumbnail sau khi chọn.
- **Hai mục tùy chọn.** Đặt **Ảnh nền thiệp** và **Câu khẩu lệnh** trong phần thu gọn **Tùy chọn thêm**. Nền tải lên chỉ áp dụng cho thiệp đang tạo. Nền microsite tiếp tục dùng key visual của chiến dịch.
- **Một nút chính.** Đặt nút **Tạo thiệp mời** ở giữa, dưới form, dạng bo tròn dài với viền xanh sáng nhẹ như ảnh. Đặt **Tạo thiệp tập thể** dưới dạng liên kết nhỏ ngay bên dưới.
- **Bố cục gọn.** Dùng một cột nội dung chính. Lược bỏ sidebar, hero marketing riêng, thẻ thống kê, badge trang trí và các đoạn giới thiệu lặp lại. Giữ hiệu ứng glow ở viền form và nút chính.

### Các màn hình còn lại

| Màn hình | Bố cục và thao tác chính |
|---|---|
| **Tạo tập thể — `/batch`** | Giữ nền chiến dịch và khung nội dung rộng hơn form cá nhân. Dùng ba bước **Nhập danh sách → Duyệt mẫu → Phát hành**. Chỉ hiện thao tác chính của bước hiện tại. Bảng tên và ảnh xuất hiện sau khi import. |
| **Xem trước và kết quả — `/invitations/:id`** | Đặt thiệp dọc ở trung tâm. Thiệp có logo và lockup phía trên, chân dung là điểm nhấn ở giữa, QR ở vùng dưới. Lúc xem trước, ưu tiên **Duyệt và phát hành**. Sau khi phát hành, ưu tiên **Tải thiệp**. Đặt RSVP, sao chép link và lưu clip thành các thao tác phụ dễ tìm. |
| **Kiosk — `/kiosk`** | Bố cục tablet với vùng quét lớn, hướng dẫn ngắn và phản hồi rõ sau khi quét. Đặt phương án đọc QR từ PNG bên dưới vùng camera. |
| **LED — `/led`** | Hiển thị toàn màn hình theo bố cục ngang của ảnh tham chiếu. Dùng key visual, lockup và chân dung Agent đang hiển thị. Các nút vận hành đặt ở kiosk. Dùng tỷ lệ 16:9 cho demo và đưa kích thước LED vào cấu hình. |

UI dùng tiếng Việt. Kiểm tra tên dài có dấu, vùng bấm trên mobile, focus bàn phím và độ tương phản. Khi AI đang xử lý, đổi trạng thái ngay tại nút chính. Hiển thị lỗi cạnh trường hoặc thao tác liên quan, giữ dữ liệu người dùng đã nhập.

## 3. Luồng tạo cá nhân

1. Yêu cầu **họ tên, tên đại lý và ảnh chân dung**. Ảnh nền và khẩu lệnh là tùy chọn. Chấp nhận JPG/PNG tối đa 5 MB mỗi file. Kiểm tra ảnh giải mã được, cho xem trước, đổi hoặc xóa. Nếu chưa tải nền, dùng nền thiệp mặc định của sự kiện.
2. Bấm **Tạo thiệp mời** để tạo chân dung AI. Hiển thị trạng thái **Đang tạo chân dung AI** và chặn gửi lặp trong lúc chờ. Nếu lỗi, giữ dữ liệu đã nhập.
3. Hiển thị thiệp hoàn chỉnh và cho đối chiếu với ảnh gốc. Trên mobile, có thể mở ảnh gốc qua thao tác **Xem ảnh gốc** để thiệp vẫn chiếm vị trí chính. Cho **Tạo lại**, **Đổi ảnh** và **Duyệt và phát hành**. Lượt tạo lại thất bại giữ bản xem trước thành công gần nhất. Đổi ảnh gốc thì cần tạo lại chân dung trước khi duyệt.
4. Khi phát hành, lưu đúng chân dung đã duyệt, nền, bố cục, thông tin Agent và mã thiệp. Mở trang kết quả ngay khi thiệp sẵn sàng. Clip có trạng thái xử lý riêng.

## 4. Tạo chân dung bằng Cloudflare FLUX.2

Dùng `@cf/black-forest-labs/flux-2-klein-9b` làm model mặc định. Nếu repo đang gọi FLUX.1, cập nhật request sang `FormData` và tái sử dụng cấu hình Cloudflare phù hợp. Tách logic gọi model khỏi UI để có thể đối chiếu với FLUX.2 Dev khi cần.

- Gửi ảnh chân dung ở `input_image_0`. Crop đầu và vai, giữ tỷ lệ, resize để cả hai chiều nhỏ hơn 512 px. Giữ ảnh gốc để đối chiếu.
- Nếu có ảnh mẫu pose, gửi ở `input_image_1`. Prompt nêu rõ ảnh 0 dùng để giữ diện mạo, ảnh 1 dùng để tham chiếu tư thế. Cho chạy chỉ với ảnh chân dung và prompt khi chưa có ảnh mẫu.
- Lấy 2–3 màu chủ đạo từ background đã chọn để hướng dẫn phối trang phục. Ưu tiên màu giúp nhân vật nổi rõ trên nền. Khi xuất thiệp, Canvas dùng chính ảnh nền gốc.
- Chọn một trang phục công sở lịch sự trong nhóm **vest, blazer, sơ mi** và một pose trong nhóm **khoanh tay, giơ ngón cái, tạo tim bằng tay, gồng hai tay phía trước**. Lưu lựa chọn cùng kết quả. Prompt yêu cầu ảnh nửa người, giữ khuôn mặt, kính và kiểu tóc, đồng thời chừa đủ khung cho tay.
- Tạo chân dung trên nền đơn giản. Nếu repo có cơ chế tách nền hoạt động, dùng ảnh đã tách cho thiệp và LED. Nếu chưa có, dùng khung crop chân dung phù hợp và ghi rõ trong README.
- Dùng kỳ vọng **giống khoảng 90%** để hướng dẫn duyệt bằng mắt. Cho đối chiếu ảnh gốc và kết quả, tạo lại khi lệch mặt hoặc lỗi pose.
- Cho người vận hành nhập Account ID và token Cloudflare trong phần cấu hình demo. Giữ token trong bộ nhớ phiên chạy. Tránh đưa token vào `VITE_*`, storage, source, log hoặc asset build. Request chỉ gửi ảnh và thông tin cần cho tạo hình.
- Hiển thị lỗi rõ khi cấu hình sai, hết hạn mức, ảnh không hợp lệ hoặc mất kết nối. Có lựa chọn **Dùng chân dung demo** với nhãn rõ để kiểm tra luồng khi chưa có token.

## 5. Luồng tạo tập thể

1. Nhập tên đại lý, tùy chọn thêm background và khẩu lệnh chung.
2. Import Excel `.xlsx` gồm **Họ tên**, **Tên file ảnh** và **Mã hồ sơ** nếu có. Cung cấp Excel mẫu. Cho tải nhiều ảnh từ máy, ghép theo tên file và sửa ghép thủ công.
3. Hiển thị tên cạnh thumbnail để kiểm tra đúng người. Báo theo dòng khi thiếu tên, thiếu ảnh, trùng mã hoặc một tên file khớp nhiều ảnh. Chỉ đưa hồ sơ có dữ liệu hợp lệ vào lô.
4. Chọn một người để tạo thử và xem thiệp hoàn chỉnh. Cho thử clip nếu dịch vụ video đã được cấu hình. Bấm **Duyệt mẫu và áp dụng cho danh sách** để lưu nền, bố cục, bảng màu, bộ trang phục, bộ pose và khẩu lệnh đã duyệt.
5. Tạo một chân dung, thiệp và QR riêng cho mỗi hồ sơ. Có thể dùng lại chân dung mẫu cho chính người đã tạo thử. Chạy tuần tự hoặc với mức song song thấp có cấu hình.
6. Hiển thị tiến độ và trạng thái **Chờ xử lý**, **Đang tạo**, **Đã phát hành**, **Lỗi**. Lưu tiến độ để có thể tiếp tục các mục còn lại sau khi reload. Cho thử lại từng mục lỗi, giữ kết quả thành công và tránh tạo thiệp trùng.
7. Cho mở hoặc tải từng thiệp, tải PNG cả lô dưới dạng ZIP và xuất bảng kết quả gồm tên, trạng thái và link thiệp.

## 6. Thiệp, QR, RSVP và clip

- **Thiệp PNG.** Dùng cùng hàm render Canvas cho preview và bản xuất. Ghép nền, logo, lockup, chân dung, họ tên, tên đại lý, thời gian, địa điểm và QR. Kiểm tra tên tiếng Việt dài, chữ tương phản và lề trống quanh QR.
- **QR và link thiệp.** QR chứa mã tham chiếu thiệp và sự kiện. Giữ mã ổn định khi tải lại hoặc cập nhật thiệp cho cùng hồ sơ. QR phải đọc được từ file PNG đã xuất.
- **RSVP.** Lưu trạng thái xác nhận theo từng thiệp trong IndexedDB và hiển thị lại sau reload. Cho sao chép link và chia sẻ file bằng tính năng của thiết bị khi khả dụng, kèm nút tải file.
- **Clip.** Cho tải clip ngắn có chuyển động đồ họa từ thiệp và hiển thị đúng định dạng mà trình duyệt xuất được. Nếu có khẩu lệnh và đã cấu hình dịch vụ video, dùng chân dung đã duyệt để tạo clip nhân vật chuyển động, đọc bằng giọng tiếng Việt mặc định và đồng bộ khẩu hình. Nếu thiếu cấu hình, vẫn cung cấp clip đồ họa và ghi rõ trạng thái clip nhân vật. Cho thử lại video riêng khi lỗi.

## 7. Kiosk và LED

- Ưu tiên camera khi thiết bị và trình duyệt hỗ trợ. Có phương án **Đọc QR từ PNG** để demo.
- Kiểm tra mã sự kiện và tra thiệp đã phát hành. Báo riêng các lỗi QR không đọc được, sai sự kiện và thiếu chân dung. Chặn camera gửi lặp cùng mã trong một lượt.
- Gửi sự kiện hiển thị qua `BroadcastChannel`. LED hiện **một Agent** với đúng chân dung đã duyệt, tên và đại lý. Lưu lượt đang hiển thị để khôi phục khi reload. Cho cấu hình thời lượng và đưa màn hình về cảnh chờ từ kiosk.
- Kiosk cho biết LED đã nhận lượt hiển thị hay chưa.

## 8. Nghiệm thu và bàn giao

- **UI.** Mở trang là thấy ngay lockup và form. Kiểm tra desktop, mobile và tablet. Kiểm tra phần tùy chọn mở/đóng, trạng thái loading, lỗi upload và tên dài. Thiệp xem trước và PNG phải cùng bố cục.
- **Cá nhân.** Upload ảnh và nền → tạo chân dung → duyệt → tải PNG → mở lại thiệp → RSVP → đọc QR từ PNG → LED hiện đúng người.
- **Tập thể.** Import ít nhất 3 hồ sơ → ghép tên với ảnh → duyệt một mẫu → phát hành cả lô → thử lại một hồ sơ lỗi → tải kết quả. Kiểm tra reload giữa lô.
- **Clip.** Tải được clip đồ họa. Nếu có tích hợp video, kiểm tra một câu khẩu lệnh tiếng Việt và ghi kết quả về chuyển động, giọng đọc và khẩu hình.
- Chạy `npm run build`. Kiểm tra trên trình duyệt nếu môi trường hỗ trợ. Bổ sung dữ liệu demo và README gồm cách chạy, chuẩn bị Excel và ảnh, nhập cấu hình Cloudflare, mở hai tab kiosk/LED và giới hạn dữ liệu giữa các thiết bị. Khi bàn giao, nêu rõ luồng đã kiểm tra với API thật, luồng dùng dữ liệu demo và hạng mục còn chờ asset hoặc cấu hình.