# Event Invitation Portal · Manulife 2027

Ứng dụng import nhân viên, tạo avatar và phát thư mời theo địa điểm Đà Lạt/Hạ Long. Dữ liệu, ảnh và lượt tạo lưu ở SQLite phía server.

- [Cài đặt chi tiết](docs/HUONG-DAN-CAI-DAT.md)
- [Đề xuất triển khai production](docs/DE-XUAT-DEPLOY.md)
- [Deploy lên laptop Linux (Dell Latitude 5430)](docs/DEPLOY-LAPTOP.md)
- [Tính năng và thay đổi của bản bàn giao](docs/CAP-NHAT-TINH-NANG.md)
- [Excel mẫu: 5 nhân viên, 2 cột](docs/templates/mau-nhan-vien.xlsx)

## Cài và chạy local

Dùng Node **22.23.4** theo `.nvmrc` (tối thiểu 22.13, có `node:sqlite`) và Python **3.12**. Cần Internet khi cài thư viện/model và gọi BFL.

```sh
nvm install
nvm use
npm ci
cp -n .env.example .env.local
# Điền thông tin trong .env.local trước khi chạy.
npm run setup:cutout
npm run dev -- --port 5173 --strictPort
```

`setup:cutout` tạo `.venv-cutout`, cài rembg/OpenCV và tải model U²-Net-P. YuNet và giấy phép MIT được đóng gói trong `server/models/`. Máy mới cần cài lại môi trường Python; không sao chép virtualenv từ máy khác.

Nếu báo `No such built-in module: node:sqlite`, chạy `nvm use` và `npm run check:node` trong đúng terminal. Không cần cài package SQLite bên ngoài.

## Cấu hình

Các biến nằm trong `.env.local`, chỉ đọc phía server, không thêm tiền tố `VITE_`:

```dotenv
ADMIN_USERNAME=manulife
ADMIN_PASSWORD=Manulife1
ADMIN_DELETE_PASSWORD=
BFL_API_KEY=
# Optional: chỉ dùng cho tra cứu logo công ty
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
EVENT_PORTAL_DB_PATH=data/event-portal.sqlite
# CUTOUT_PYTHON=/absolute/path/to/python
```

Tài khoản trên là cấu hình demo. Đặt mật khẩu riêng khi triển khai thật. Nhân viên đăng nhập bằng `ma_nhan_vien` đã import, mật khẩu cũng chính là `ma_nhan_vien` (mã này đồng thời là mã số đại lý). Thay env cần khởi động lại server.

## Các màn hình

| Route | Chức năng |
| --- | --- |
| `/`, `/nhan-thu-moi` | Nhân viên đăng nhập, upload ảnh, nhận thư mời, xem/chọn/tải các ảnh đã tạo |
| `/dashboard` | Quản trị đăng nhập, tìm/lọc nhân viên, xem ảnh và trạng thái nhận, xuất báo cáo |
| `/dashboard/hang-cho` | Theo dõi hàng chờ và từng lượt tạo ảnh |
| `/dashboard/du-lieu` | Import Excel, tải file mẫu, xem lịch sử import, xóa toàn bộ dữ liệu |

Trang nhân viên không có liên kết quản trị; truy cập `/dashboard` trực tiếp. `/admin/*`, `/join`, `/employee/*` chuyển sang các màn hình hiện tại. Source và route demo/LED cũ vẫn còn để tương thích; chúng chưa được loại khỏi ứng dụng. Khi đưa lên production cần xử lý các route cũ theo tài liệu deploy.

## Import và nhận thư mời

Excel cần hai cột `ma_nhan_vien`, `ho_ten`; hỗ trợ tiêu đề tiếng Việt tương ứng. Mẫu có ML001–ML005. File tối đa 5 MB và 10.000 dòng; giữ mã dạng Text để bảo toàn số 0 đầu.

Cột tùy chọn `vip`: `VIP` ẩn khu vực và mã nhân viên trên thiệp; `KHACHMOI` ẩn mã nhân viên, vẫn in khu vực; để trống thì in đủ. Import lại file có cột này sẽ bổ sung cho người chưa có giá trị; thiệp đã tạo trước đó giữ nguyên cho đến khi tạo lại.

Mã nhân viên dùng đăng nhập, độc lập với mã đại lý nhập trên form. Nhân viên chọn Đà Lạt/Hạ Long trên form nhận thư mời. Import lại không ghi đè ảnh/lượt/thông tin đã đăng ký.

1. Nhân viên điền tên, tên đại lý, mã đại lý và upload JPG/PNG tối đa 15 MB, 40 megapixel.
2. Server xác thực lượt tạo, tìm mặt và chuẩn bị ảnh tham chiếu. Ảnh không có mặt rõ hoặc có nhiều mặt bị từ chối.
3. BFL tạo avatar mặc áo xanh theo một pose được chọn ngẫu nhiên: Stronger, Faster hoặc Better.
4. Python tách nền, trình duyệt ghép avatar với background đúng địa điểm, tên/đại lý và KV thành PNG 1080×1920.
5. Server lưu kết quả và thời điểm nhận trong cùng transaction. Mỗi nhân viên tối đa 5 kết quả thành công; lỗi không trừ lượt. Không tự retry API tạo ảnh.

Trên desktop, thư mời đang chọn nằm bên trái và bộ ảnh/nút thao tác bên phải; điện thoại xếp dọc. Có thể mở lớn, chọn lại và tải từng ảnh. Chọn/tải ảnh không dùng thêm lượt và không đổi thời điểm đã nhận. Nhân viên chỉ có quyền với ảnh của chính mình.

## Pipeline ảnh hiện tại

| Bước | Công nghệ |
| --- | --- |
| Tạo avatar | Black Forest Labs `flux-3.1-image`, `mode: fast` |
| Tìm khuôn mặt | YuNet + OpenCV, CPU local; kiểm tra landmarks, không nhận diện danh tính |
| Tách nền | U²-Net-P + rembg, CPU local |
| Ghép thiệp | Canvas trong trình duyệt |
| Lưu metadata/ảnh | SQLite tích hợp Node.js |

Bản code hiện tại không có tích hợp Ollama. Tên, mã nhân viên và đại lý không được đưa vào prompt. Ba ảnh tham chiếu là vùng mặt upload, vùng vải/logo áo và ảnh pose. `portraitIdentity` giữ đúng ảnh mặt đã gửi; `portraitSource` giữ ảnh AI gốc để đối chiếu.

Prompt v19 bỏ lựa chọn Dáng người trên form. Mọi lượt mới dùng tỷ lệ cơ thể cân đối, tự nhiên; không tự phân loại nam/nữ từ ảnh hoặc tên. Mẫu pose chỉ hướng dẫn khớp tay và động tác, không sao chép vóc dáng. Phần thân vẫn do AI dựng lại, chưa có bảo đảm khớp hoàn toàn ảnh upload.

Prompt v19 yêu cầu giữ đặc điểm người trong ảnh, nhìn chính diện, ngẩng đầu khi ảnh gốc cúi, và thực hiện đúng động tác: Stronger nắm tay cạnh vai; Faster nắm đấm hướng trước; Better giơ duy nhất ngón trỏ với tay duỗi trước. Chỉ tay còn lại đặt ở hông. Prompt không phải cơ chế khóa khuôn mặt/giải phẫu; chưa có bảo đảm giống 99% hoặc tự kiểm tra pose đầu ra.

Compositor giới hạn silhouette 490×650 px trong vùng an toàn trên thiệp để mũ/tóc không che tiêu đề; KV nằm trước avatar. Thiệp bố cục cũ được ghép lại từ avatar đã lưu khi mở, không gọi lại AI hoặc dùng thêm lượt. Đổi prompt không tự tạo lại các avatar cũ.

## SQLite, reset và dọn file

Mặc định dữ liệu nằm ở `data/event-portal.sqlite`, gồm cả BLOB ảnh. Các thiết bị dùng cùng server đọc chung dữ liệu. Server tạo schema tự động nếu chưa có database.

Để reset sạch, **dừng server và các tiến trình đang dùng cùng database trước**:

```sh
nvm use
npm run reset:data -- --yes
npm run dev -- --port 5173 --strictPort
```

Trên dashboard, tab **Quản lý dữ liệu**, nút **Xóa toàn bộ dữ liệu** (cần mật khẩu cấp 2) xóa mọi nhân viên, thư mời, ảnh, lượt tạo và lịch sử import, giữ cài đặt sự kiện. Lệnh reset xóa cả cài đặt.

Lệnh reset đọc `EVENT_PORTAL_DB_PATH` từ môi trường hoặc `.env.local`; xóa toàn bộ nhân viên, ảnh, lượt tạo, cấu hình, import và lịch sử migration; giữ schema, checkpoint WAL và VACUUM để thu hồi dung lượng. Đây là thao tác xóa dữ liệu. Đăng nhập lại và import Excel sau khi reset. Lệnh không đụng tới env, asset, thư viện/model hoặc IndexedDB cũ trong trình duyệt.

Để dọn các file tái tạo được, không xóa SQLite:

```sh
npm run clean -- --dry-run
npm run clean
```

Lệnh clean dọn `dist/`, kết quả test, cache TypeScript/Python và `.DS_Store`. Giữ `node_modules`, `.venv-cutout`, `.cutout-models`, source và fixture test. Trước khi sao lưu SQLite, dừng server rồi sao chép toàn bộ `data/`, gồm WAL/SHM nếu còn.

## Build và kiểm thử

```sh
npm run build
npm run preview -- --port 4173 --strictPort
npm test
```

Preview có API SQLite/BFL/Python nhưng chỉ phục vụ xem thử bản build. Production cần server API riêng; không chỉ upload `dist/`. Xem [đề xuất deploy](docs/DE-XUAT-DEPLOY.md).

`npm test` build/typecheck rồi chạy project Playwright `campaign` bằng Google Chrome, server cổng 5175 và SQLite tạm. BFL được mock; xử lý local chạy thật, không tự phát sinh phí tạo ảnh. Các bài `activate*.spec.ts` thuộc project `legacy`, giữ để kiểm tra chọn lọc và không chạy mặc định.

## Cấu trúc

- `src/campaign/`: UI hiện tại, API client, prompt và compositor.
- `src/activate/`: tiện ích dùng chung và các module tương thích cũ.
- `server/`: API, quyền truy cập, SQLite và worker Python.
- `server/models/`: model YuNet, nguồn và giấy phép.
- `public/`: asset sự kiện, tham chiếu và asset phục vụ các luồng còn giữ.
- `docs/`: cài đặt, đề xuất deploy, Excel mẫu và tài liệu thiết kế hiện tại.
- `scripts/`: kiểm tra Node, cài model, clean và reset dữ liệu.
- `tests/`: kiểm thử, helper và fixture.

Khi gửi source hoặc build Docker image, loại `.env.local`, `data/`, `node_modules/`, `.venv-cutout/`, `.cutout-models/`, `dist/` và kết quả test. Giữ `.env.example`, lockfile, asset, model YuNet và giấy phép; máy nhận cài lại bằng hướng dẫn trên. Dữ liệu cần chuyển riêng bằng bản sao lưu nhất quán.

Tạo chân dung dùng [FLUX 3.1 Image](https://docs.bfl.ai/flux_3_1/flux31_image_overview) qua BFL API với `mode: fast`. Điền `BFL_API_KEY` trong `.env.local`, rồi khởi động lại `npm run dev`. Docker/NAS: điền key trong `.env`, rồi chạy `docker compose up -d --build`. Key chỉ dùng phía server, không đặt tiền tố `VITE_`.
