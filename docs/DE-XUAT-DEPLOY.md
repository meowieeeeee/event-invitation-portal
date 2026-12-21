# Đề xuất deploy Event Invitation Portal

Ngày rà soát: 19/12/2026. Đây là thiết kế triển khai đề xuất, chưa phải bộ Docker/deploy đã thực thi. Repo hiện chưa có server production độc lập, Dockerfile hoặc Compose dùng ngay.

## 1. Kiến trúc phù hợp với bản code hiện tại

Đề xuất một VPS Linux có ổ lưu bền, chạy Docker Compose. Cloudflare tiếp tục tạo avatar; Python xử lý mặt/tách nền ngay trên server. Máy cá nhân có thể tắt sau khi deploy.

```mermaid
flowchart LR
  U[Người dùng] --> N[Nginx + HTTPS]
  N --> W[React dist + public assets]
  N --> A[Node API nội bộ]
  A --> D[(SQLite trên volume)]
  A --> P[Python YuNet + U2NetP CPU]
  A --> C[Cloudflare FLUX]
```

Nginx phục vụ web và chuyển `/api/*` tới Node dưới cùng domain. Node dùng một Python subprocess tồn tại lâu như worker hiện tại. Vì vậy giai đoạn đầu nên đóng Node và môi trường Python trong cùng container ứng dụng; không cần biến worker thành HTTP service riêng.

SQLite chỉ được một instance ứng dụng chính ghi trên đĩa local của VPS. Không đặt database trên filesystem tạm hoặc dùng chung file qua network giữa nhiều máy. Chạy nhiều replica cần thiết kế lại sessions, hàng đợi và database.

## 2. Những gì đã có và cần làm

| Thành phần | Hiện có | Việc cần làm cho production |
| --- | --- | --- |
| Web | React/Vite, build ra dist | Nginx phục vụ static; fallback route về index.html |
| API | Handler gắn vào Vite dev/preview plugin | Tạo entrypoint Node production, adapter Request/Response và npm start |
| Quyền truy cập | Env + cookie HttpOnly, sessions trong RAM | Giữ kiểm tra quyền; xác định trusted proxy/HTTPS và cookie Secure |
| Dữ liệu | SQLite + assets BLOB | Volume bền, backup, kiểm tra dung lượng |
| Xử lý ảnh | Python subprocess và model CPU | Cài Python 3.12, requirements, model trong image/volume |
| Tạo avatar | Relay Cloudflare | Secret ở server, timeout và giới hạn đồng thời |

Không dùng `npm run dev` hoặc `vite preview` làm server production. Vite xác định preview chỉ để xem thử bản build local: [tài liệu Vite](https://vite.dev/guide/static-deploy.html).

Các handler có thể tái sử dụng: `createDataHandler`, `createPortraitHandler`, `createCutoutHandler`, `CutoutWorker` và `PortalAuth`. Khi tách khỏi Vite, phải giữ auth gate cho `/api/portrait/*`, origin check, quyền đọc assets và cookie; không chỉ nối trực tiếp handler tạo ảnh ra Internet.

## 3. Container và dữ liệu

Đề xuất hai service:

- **web**: Nginx, static `dist/`, TLS hoặc đứng sau TLS proxy.
- **app**: Node 22.23.4 + Python 3.12 + requirements/model; quản lý SQLite và worker.

Các đường dẫn dự kiến trong app:

| Đường dẫn | Cách lưu |
| --- | --- |
| `/app/data` | Volume bền, chứa SQLite và WAL/SHM |
| `/app/.cutout-models` | Model U²-Net-P cài khi build hoặc volume đã chuẩn bị |
| `/app/server/models` | YuNet đóng gói cùng source, kèm giấy phép MIT |
| `/opt/venv` | Môi trường Python cài trong Linux image |

Cấu hình dự kiến: `EVENT_PORTAL_DB_PATH=/app/data/event-portal.sqlite`, `CUTOUT_PYTHON=/opt/venv/bin/python`. Worker hiện giải quyết đường dẫn model theo root project; cần giữ layout `/app` hoặc cập nhật code tương ứng.

Docker volume tồn tại độc lập với vòng đời container: [tài liệu Docker volumes](https://docs.docker.com/engine/storage/volumes/). Không chạy lệnh xóa volume dữ liệu trong quy trình cập nhật thông thường.

Không copy `node_modules`/virtualenv từ macOS vào Linux. Cài dependencies lại trong đúng image, dùng `npm ci` và `server/requirements-cutout.txt`; không bake `.env.local`, SQLite có dữ liệu hoặc credential vào image. Giữ license/source của YuNet khi đóng gói.

## 4. Tài nguyên và tải

Có thể bắt đầu **thử tải** với 4 vCPU, RAM 8 GB và SSD lưu bền. Đây là giả định khởi điểm, chưa phải cấu hình đã benchmark cho số lượng khách cụ thể. Dung lượng SSD cần tính theo số nhân viên × tối đa 5 ảnh × dung lượng các bản original/source/cutout/preview, cộng backup và khoảng trống.

Pipeline hiện tại dùng CPU cho tìm mặt/tách nền, không cần GPU để chạy hai bước đó. Avatar được tạo ở Cloudflare, nên chi phí API vẫn phát sinh theo sử dụng.

Hiện relay giới hạn hai yêu cầu tạo ảnh đồng thời và worker local xử lý tuần tự, hàng chờ ngắn. Trước sự kiện đông người, cần đo tải thực tế và triển khai hàng đợi job bền, giới hạn theo người dùng, trạng thái tiến trình và cơ chế phục hồi. Luồng hiện tại phụ thuộc trình duyệt để gọi từng bước và ghép canvas; chưa có hàng đợi server bảo đảm hoàn thành khi khách đóng tab.

## 5. Trình tự thực hiện

1. Tạo API server production và lệnh start; giữ Node/worker graceful shutdown, log lỗi không chứa ảnh/token.
2. Viết Dockerfile và Compose cho web/app, volume và healthcheck.
3. Cài model ở bước build/setup; readiness phải kiểm tra SQLite, Python và model trước khi nhận lượt tạo.
4. Cấu hình domain, HTTPS, cùng origin `/api/`, SPA fallback. Truyền đúng host/protocol để origin check và cookie hoạt động sau proxy.
5. Cấu hình Nginx upload limit phù hợp request multipart, timeout lớn hơn thời gian tạo ảnh/cutout. Không log request body chứa ảnh.
6. Đặt env production, tắt `EVENT_PORTAL_TEST_MODE`, bảo đảm reset endpoint dành cho test không hoạt động.
7. Gỡ hoặc chặn các route demo/LED/legacy trước khi public; source hiện vẫn có route fallback cũ, gồm luồng migration IndexedDB.
8. Chạy staging với SQLite riêng. Import Excel thử, kiểm tra quyền, ảnh, chọn/tải, quota, hết phiên, reload và restart container.
9. Xác nhận volume giữ dữ liệu sau recreate container; thử restore backup.
10. Đo tải với số lượt tạo đồng thời dự kiến rồi mới chạy sự kiện thật.

Việc gọi BFL thật trong staging cần ngân sách/số lượt thử được thống nhất. Bộ test Playwright hiện mock provider, không chứng minh chất lượng ảnh hoặc sức chịu tải production.

## 6. Secrets, phiên và sao lưu

Dùng biến môi trường hoặc secret store cho `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `BFL_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`. Không đặt tiền tố `VITE_`. Mật khẩu dùng chung hiện tại là cơ chế demo; cần đánh giá tách mật khẩu quản trị khỏi nhân viên trước khi chạy thật.

Sessions hiện nằm trong RAM: restart app làm mất phiên đăng nhập; nhiều replica không chia sẻ session. Giai đoạn đầu chạy một app instance. Nếu cần giữ phiên qua restart hoặc scale ngang, chuyển session sang kho lưu chung và kiểm thử lại.

Backup nhất quán bằng SQLite backup API, hoặc dừng app trước khi sao chép cả thư mục dữ liệu. Không copy riêng file chính khi đang có ghi WAL. Backup cần nằm ngoài VPS, giới hạn người truy cập vì chứa ảnh và hồ sơ cá nhân. Thử khôi phục định kỳ; thống nhất thời hạn lưu ảnh với đơn vị tổ chức.

Reset demo chỉ chạy khi đã dừng ứng dụng:

```sh
npm run reset:data -- --yes
```

Không đặt reset vào lệnh start, entrypoint hoặc deployment hook.

## 7. Nếu bổ sung Ollama

Bản repo này chưa gọi Ollama; không cần thêm Ollama để chạy pipeline hiện tại. Nếu một nhánh khác dùng Ollama, cần xác nhận tên model và chức năng trước khi chọn CPU/RAM/VRAM.

Có thể thêm service nội bộ `ollama`, volume lưu model và backend gọi bằng hostname service, ví dụ `http://ollama:11434`. Không dùng localhost giữa hai container và không cho browser truy cập trực tiếp. Giữ API model trong mạng nội bộ; chỉ public web/API đã có auth. Cấu hình CPU/GPU theo [tài liệu Docker Ollama](https://docs.ollama.com/docker).

Không chốt cấu hình GPU hoặc giá thuê khi chưa biết model, lượng request và độ trễ chấp nhận được.

## 8. Tiêu chí bàn giao

Deploy được coi là hoàn tất khi có server production chạy độc lập với Vite, TLS/domain, SQLite bền qua restart, backup/restore đã thử, quyền truy cập đúng và một lượt tạo thật được kiểm tra theo ngân sách. Tài liệu này chưa tuyên bố các hạng mục đó đã được triển khai.
