# Thông tin bản bàn giao · 19/12/2026

Bản source Event Invitation Portal hiện tại dành cho luồng quản trị và nhân viên nhận thư mời Manulife 2027.

## Tính năng hiện có

| Khu vực | Nội dung |
| --- | --- |
| Nhân viên | Đăng nhập bằng mã đã import và mật khẩu chung từ env; nhập tên, tên đại lý, mã đại lý và upload ảnh |
| Quản trị | `/dashboard`: đăng nhập từ env, import Excel, tìm/lọc nhân viên, xem ảnh, số lượt và trạng thái nhận, xuất báo cáo |
| Địa điểm | Đà Lạt/Hạ Long lấy từ hồ sơ import, dùng bộ background/lịch trình tương ứng |
| Nhận thư mời | Tạo avatar, tách nền, ghép thiệp PNG 1080×1920, lưu ảnh và thời điểm nhận vào SQLite |
| Bộ ảnh | Hiển thị các ảnh đã tạo; mở lớn, chọn lại ảnh đang dùng và tải từng ảnh; lựa chọn được lưu sau reload |
| Quota | Tối đa 5 kết quả thành công/người; lỗi tạo/tách nền/ghép/lưu không trừ lượt; chọn/tải ảnh không trừ lượt |
| Hiển thị | Desktop chia hai cột: thư mời bên trái, thao tác và bộ ảnh bên phải; điện thoại xếp dọc |
| Đăng nhập | Trang nhân viên đã ẩn liên kết Quản trị sự kiện; admin truy cập `/dashboard` trực tiếp |
| Form | Chỉ giữ thông tin đăng ký và upload; không còn trường chọn Dáng người |

Mã nhân viên đăng nhập khác mã đại lý trên thiệp. Tên trên thiệp lấy từ form, không tự thêm Anh/Chị. Trạng thái nhận thư mời độc lập với RSVP tương thích cũ.

## Các cập nhật gần nhất về ảnh

- **Nhận diện mặt:** thay LBP bằng YuNet/OpenCV chạy CPU, kiểm tra landmarks; đã sửa trường hợp bắt nhầm chiếc bình thành khuôn mặt. Không tìm được một mặt hợp lệ hoặc có nhiều mặt thì dừng trước khi gọi tạo ảnh.
- **Tham chiếu:** gửi vùng mặt upload, vùng vải/logo áo và một ảnh pose. Giữ chính xác vùng mặt gửi đi trong `portraitIdentity`, ảnh AI gốc trong `portraitSource` để đối chiếu.
- **Pose:** chọn ngẫu nhiên Stronger/Faster/Better mỗi lượt. Stronger nắm tay cạnh vai; Faster duỗi tay đưa nắm đấm ngang ra trước; Better duỗi tay, giơ duy nhất ngón trỏ. Prompt đặt động tác bắt buộc lên đầu; chỉ tay còn lại đặt ở hông.
- **Góc nhìn:** yêu cầu đầu ngay ngắn, nhìn chính diện vào camera, ngẩng cằm khi ảnh gốc cúi, đồng thời giữ đặc điểm khuôn mặt và phụ kiện.
- **Cơ thể:** dùng hướng cân đối, tự nhiên; tỷ lệ cổ, vai, thân, tay hợp lý với đầu. Không tự phân loại nam/nữ từ ảnh hoặc tên; không sao chép vóc dáng người mẫu pose.
- **Áo:** prompt hiện tại **v20** yêu cầu áo thun xanh Manulife cổ tròn tay ngắn như `public/nhan-thu-moi/áo.jpeg`; hai gấu tay áo ở bắp tay, khuỷu/cẳng tay/cổ tay để trần, logo ba vạch trắng ở ngực. Không lấy kiểu áo dài tay từ ảnh pose.
- **Bố cục:** giới hạn toàn bộ avatar trong vùng an toàn, kể cả mũ/tóc cao, để không che tiêu đề. KV được vẽ phía trước. Các thiệp bố cục cũ được ghép lại khi mở mà không gọi AI hoặc dùng thêm lượt.

Prompt mới chỉ áp dụng khi tạo ảnh mới. Ghép lại bố cục không sửa pixel khuôn mặt, áo hoặc tay đã sai trong avatar cũ. Model vẫn sinh lại hình ảnh; chưa có bảo đảm giống 99%, đúng giải phẫu, pose hoặc độ dài tay áo cho mọi lượt, và chưa có bộ kiểm tra tự động chất lượng ảnh đầu ra.

## Công nghệ và dữ liệu

- Web React/Vite; API Node.js, SQLite; Python 3.12 cho YuNet và U²-Net-P.
- Avatar tạo qua Cloudflare `@cf/black-forest-labs/flux-2-klein-4b`. Repo hiện chưa tích hợp Ollama.
- Tài khoản và API token đọc từ env phía server. Cookie HttpOnly và quyền sở hữu được kiểm tra ở API.
- SQLite local đã reset sạch theo yêu cầu trước khi đóng gói. ZIP không kèm database; máy nhận tự tạo schema khi chạy và cần import lại Excel.
- ZIP không chứa `.env.local`, thư viện đã cài, virtualenv, model U²-Net-P tải về, build/cache và kết quả test. Có `.env.example`, lockfile, asset, Excel mẫu và model YuNet kèm giấy phép.

## Tài liệu đi kèm

1. [README](../README.md): chạy nhanh, cấu hình, tính năng, reset/clean.
2. [Cài đặt chi tiết](HUONG-DAN-CAI-DAT.md): Node, Python, thư viện, model và xử lý lỗi thường gặp.
3. [Đề xuất deploy](DE-XUAT-DEPLOY.md): VPS/Docker, API production, model CPU, volume SQLite và backup.
4. [Excel mẫu](templates/mau-nhan-vien.xlsx): 5 người, hai cột mã nhân viên và họ tên.

## Kiểm tra và phạm vi bàn giao

Bản source đóng gói ngày 19/12/2026 đã chạy lại build/typecheck và toàn bộ 16 test campaign, tất cả đều qua. Không gọi Cloudflare thật khi kiểm tra hoặc đóng gói.

Test tự động mock Cloudflare và chạy xử lý local thật; chúng kiểm tra payload, lưu dữ liệu, quyền, quota, ảnh tải xuống, lựa chọn ảnh và responsive, không chứng minh chất lượng mọi ảnh AI. Bản v20 chưa được xác nhận bằng lượt Cloudflare thật mới; không tự gọi API tính phí khi đóng gói.

Source chưa có Dockerfile, Compose hoặc server API production độc lập. File deploy là đề xuất triển khai; không chỉ upload `dist/` lên hosting tĩnh vì ứng dụng còn cần API và Python. Các module/route legacy còn được source sử dụng đã giữ lại; xử lý các route này trước khi public theo tài liệu deploy.
