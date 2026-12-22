# Hướng dẫn cài đặt và chạy Event Invitation Portal

Hướng dẫn dành cho máy mới hoặc máy vừa nhận source dự án. Chạy các lệnh bên dưới trong thư mục `event-invitation-portal`, nơi có file `package.json`.

## 1. Chuẩn bị

| Thành phần | Yêu cầu |
| --- | --- |
| Node.js | Từ **22.13.0** trở lên, có `node:sqlite`; `.nvmrc` ghim **22.23.4** |
| npm | Đi kèm Node.js |
| Python | Dùng **Python 3.12**, là bản đã kiểm tra với bộ tách nền của dự án; cần có `venv` và `pip` |
| Black Forest Labs | BFL_API_KEY cho FLUX 3.1 Image fast |
| Internet | Cần khi cài thư viện, tải model lần đầu và khi tạo chân dung qua BFL |
| Google Chrome | Chỉ cần nếu chạy bộ kiểm thử tự động hiện tại |

Kiểm tra Node và npm:

```sh
node --version
npm --version
```

Nếu dùng nvm, chạy trong thư mục dự án trước khi cài thư viện:

```sh
nvm install
nvm use
npm run check:node
```

`nvm use` đọc phiên bản từ `.nvmrc`; nếu phiên bản này đã có trên máy, không cần chạy lại `nvm install`. Kiểm tra Node trong đúng terminal sẽ dùng để chạy dự án, vì một máy có thể có nhiều bản Node. Trên Windows với nvm-windows, dùng `nvm install 22.23.4` và `nvm use 22.23.4`.

Kiểm tra Python trên macOS/Linux:

```sh
python3 --version
```

Trên Windows, dùng PowerShell:

```powershell
python --version
```

Tài khoản quản trị nằm trong `ADMIN_USERNAME`/`ADMIN_PASSWORD`; nhân viên đăng nhập bằng `ma_nhan_vien`, mật khẩu cũng là `ma_nhan_vien`. Không cần cài MySQL, PostgreSQL, SQLite CLI hoặc GPU. Ứng dụng dùng SQLite tích hợp trong Node.js và tách nền bằng CPU.

## 2. Cài thư viện JavaScript

```sh
cd event-invitation-portal
npm ci
```

Nếu terminal đã mở đúng thư mục dự án thì bỏ qua lệnh `cd`. `npm ci` cài đúng phiên bản trong `package-lock.json`; không cần cài từng thư viện riêng.

Các nhóm thư viện chính:

| Thư viện | Công dụng |
| --- | --- |
| React, React DOM, React Router | Giao diện và điều hướng |
| Vite, TypeScript | Chạy dev, kiểm tra kiểu và build |
| ExcelJS | Import danh sách nhân viên và xuất báo cáo Excel |
| Lucide React, Be Vietnam Pro | Icon và font tiếng Việt |
| GSAP, `@gsap/react` | Hiệu ứng của các màn trình chiếu cũ |
| `qrcode`, `jsqr` | Đọc/tạo QR trong các luồng tương thích cũ |
| Playwright | Kiểm thử tự động |

## 3. Cấu hình API và dữ liệu

Tạo `.env.local` từ file mẫu. Lệnh dưới đây giữ nguyên file nếu máy đã có cấu hình.

macOS/Linux:

```sh
cp -n .env.example .env.local
```

Windows PowerShell:

```powershell
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Mở `.env.local`, điền BFL_API_KEY từ dashboard.bfl.ai. Giữ hoặc cập nhật tài khoản quản trị như sau:

```dotenv
BFL_API_KEY=
# Optional: chỉ dùng cho tra cứu logo công ty
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
ADMIN_USERNAME=manulife
ADMIN_PASSWORD=Manulife1
ADMIN_DELETE_PASSWORD=
EVENT_PORTAL_DB_PATH=data/event-portal.sqlite
```

Không thêm tiền tố `VITE_` cho các biến credential. Chúng được đọc phía server, không đưa vào bundle trình duyệt. Nếu sửa `.env.local` khi ứng dụng đang chạy, dừng bằng `Ctrl+C` rồi chạy lại.

SQLite và các bảng được tạo tự động trong `data/` khi server khởi động. Không có bước chạy migration hoặc import SQL thủ công cho máy mới. Máy đã có dữ liệu thì giữ nguyên `data/`.

## 4. Cài thư viện Python và model tách nền

```sh
npm run setup:cutout
```

Script tự thực hiện:

1. Tạo môi trường Python riêng tại `.venv-cutout/`.
2. Cài `rembg[cpu]==2.0.92` cùng các thư viện phụ thuộc từ `server/requirements-cutout.txt`.
3. Tải model **U²-Net-P (`u2netp`)** vào `.cutout-models/`.
4. Nạp model để kiểm tra cài đặt.

Không cần tự kích hoạt môi trường ảo hoặc chạy `pip install` từng thư viện. Khi chạy ứng dụng, server tự dùng Python trong `.venv-cutout/`. Sau khi cài xong, phần tách nền xử lý local; bước tạo chân dung vẫn gọi BFL.

Nếu macOS/Linux có nhiều bản Python và lệnh `python3.12` trỏ đúng bản cần dùng, chỉ định khi cài lần đầu:

```sh
CUTOUT_SETUP_PYTHON=python3.12 npm run setup:cutout
```

Trên Windows, nếu chỉ có Python Launcher `py` mà không có lệnh `python`, tạo môi trường trước rồi chạy setup:

```powershell
py -3.12 -m venv .venv-cutout
npm run setup:cutout
```

Các lệnh chọn Python ở trên áp dụng khi chưa có `.venv-cutout/`; script giữ môi trường đã tồn tại. Với máy nhận source mới, cần tạo lại môi trường trên chính máy đó.

## 5. Chạy ứng dụng

```sh
npm run dev -- --port 5173 --strictPort
```

Giữ terminal này mở và truy cập **http://127.0.0.1:5173**.

- **Quản trị viên:** vào `/dashboard`, đăng nhập `manulife` / `Manulife1` theo env. Import hai cột `ma_nhan_vien`, `ho_ten`. File mẫu có 5 người.
- **Nhân viên:** vào `/`, đăng nhập bằng `ma_nhan_vien` (mật khẩu trùng mã). Mã này cũng là mã số đại lý in trên thiệp; tải chân dung rồi bấm **Nhận thư mời**. Nhân viên chọn Đà Lạt hoặc Hạ Long trên form; thiệp được ghép theo lựa chọn này.
- File mẫu: [mau-nhan-vien.xlsx](templates/mau-nhan-vien.xlsx). Giao diện quản trị cũng có nút tải mẫu.

Sau khi đăng nhập, kiểm tra bộ tách nền bằng cách mở URL này trong cùng trình duyệt:

```text
http://127.0.0.1:5173/api/portrait/cutout/status
```

Nếu sẵn sàng, phản hồi có `"ready": true` và `"model": "u2netp"`. Việc kiểm tra trạng thái này không gọi tạo ảnh BFL.

Để điện thoại hoặc máy khác cùng mạng truy cập, dừng dev rồi chạy:

```sh
npm run dev -- --host 0.0.0.0 --port 5173 --strictPort
```

Trên thiết bị khác, mở `http://IP_CUA_MAY_CHAY_SERVER:5173`, thay phần IP bằng địa chỉ mạng LAN của máy chủ. Mọi thiết bị cần dùng cùng máy chủ để chia sẻ danh sách, ảnh và lượt tạo.

## 6. Build và chạy bản build tại máy

```sh
npm run build
npm run preview -- --port 4173 --strictPort
```

Mở **http://127.0.0.1:4173**. Lệnh build tạo thư mục `dist/`; lệnh preview chạy cả giao diện và các API của dự án. Python, model, `.env.local` và thư mục dữ liệu vẫn cần có trên máy chạy server.

Chỉ đưa `dist/` lên hosting tĩnh sẽ thiếu API tạo ảnh, tách nền và SQLite. Hướng dẫn này dùng dev/preview để chạy tại máy, không thiết lập dịch vụ production tự khởi động.

## 7. Chạy kiểm thử — tùy chọn

Cấu hình Playwright hiện dùng Google Chrome. Nếu máy chưa có Chrome, cài browser bằng:

```sh
npx playwright install chrome
```

Sau đó chạy:

```sh
npm test
```

Cần hoàn tất `npm run setup:cutout` trước khi test vì có bài dùng bộ tách nền local thật. `npm test` tự build/typecheck rồi chạy bộ test UI 2027 ở cổng **5175**, dùng SQLite tạm riêng và mô phỏng API tạo ảnh BFL. Các bài `activate*.spec.ts` là luồng cũ, không chạy mặc định.

## 8. Các lệnh thường dùng

| Lệnh | Khi dùng |
| --- | --- |
| `npm ci` | Cài thư viện Node trên máy mới hoặc theo lockfile mới |
| `npm run setup:cutout` | Cài/kiểm tra Python và model tách nền |
| `npm run dev -- --port 5173 --strictPort` | Chạy khi phát triển/demo |
| `npm run build` | Kiểm tra TypeScript và tạo bản build |
| `npm run preview -- --port 4173 --strictPort` | Xem bản build tại máy |
| `npm test` | Chạy kiểm thử tự động |
| `npm run clean -- --dry-run` | Xem các file build/cache sẽ được dọn |
| `npm run clean` | Dọn file build/cache; giữ dữ liệu, credential và thư viện |

Sau `npm run clean`, cần build lại trước khi dùng preview.

## 9. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
| --- | --- |
| `ERR_UNKNOWN_BUILTIN_MODULE: node:sqlite` khi nạp Vite | Chạy `npm run check:node`, chuyển sang Node trong `.nvmrc` bằng `nvm use`, rồi chạy lại. Node 20 và Node 22 dưới 22.13 chưa đáp ứng cấu hình chạy của dự án; cài thêm package `sqlite` không sửa được module tích hợp này |
| Server chạy được nhưng không đọc được SQLite | Kiểm tra đường dẫn `EVENT_PORTAL_DB_PATH` và quyền ghi thư mục `data/`, rồi khởi động lại server |
| Không tìm thấy Python, `venv` hoặc `pip` | Cài/bổ sung các thành phần này cho Python 3.12, rồi chạy lại `npm run setup:cutout` |
| Bộ tách nền báo chưa sẵn sàng hoặc thiếu model | Chạy lại `npm run setup:cutout`; kiểm tra endpoint trạng thái trước khi tạo ảnh |
| Cổng 5173 đang được sử dụng | Dừng phiên ứng dụng cũ, hoặc dùng `--port 5174 --strictPort` và mở địa chỉ tương ứng |
| Chưa cấu hình API hoặc token không hợp lệ | Điền credential đúng trong `.env.local`, sau đó dừng và chạy lại server |
| Playwright không tìm thấy Chrome | Cài Google Chrome hoặc chạy `npx playwright install chrome` |
| Giao diện mở được nhưng không tạo chân dung | Xem Response của `/api/portrait/generate` trong DevTools; lỗi dịch vụ hoặc bộ lọc BFL không được khắc phục bằng cách cài lại thư viện |

## 10. Khi chuyển source sang máy khác

Giữ `src/`, `server/`, `public/`, `scripts/`, các file cấu hình (bao gồm `.nvmrc`), `package.json`, `package-lock.json` và `.env.example`. Giữ thêm `tests/` nếu cần kiểm thử, `docs/` để có tài liệu và mẫu Excel.

Không cần gửi `node_modules/`, `.venv-cutout/`, `.cutout-models/`, `dist/`, cache hoặc ảnh/log thử nghiệm. Máy nhận chạy lại các bước cài đặt trong tài liệu này. Credential `.env.local` được cấu hình riêng trên máy nhận.

Nếu cần chuyển cả dữ liệu sự kiện, dừng server trước rồi sao chép **toàn bộ thư mục `data/`**. Không chỉ sao chép mỗi file `.sqlite` khi server còn đang ghi vì dữ liệu mới có thể nằm trong file WAL.

## Tài liệu vận hành

- [README hiện tại](../README.md): luồng ảnh, chọn/tải ảnh và reset dữ liệu.
- [Đề xuất deploy](DE-XUAT-DEPLOY.md): server production, Docker, volume, backup và model local.

Bộ tìm mặt hiện dùng YuNet/OpenCV; máy đã cài trước đó cần chạy lại `npm run setup:cutout` để bổ sung thư viện. Model YuNet được đóng gói ở `server/models/`, kèm giấy phép và nguồn. Repo hiện chưa tích hợp Ollama.
