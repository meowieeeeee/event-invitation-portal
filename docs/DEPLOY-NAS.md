# Deploy lên Synology NAS (Docker Compose)

Một container chạy cả web, API, SQLite và bộ tách nền Python. Ảnh lưu thành file trong
`/volume4/Bigboy/docker/invitation-image/`; SQLite chỉ giữ metadata.

```
Trình duyệt ──https──> DSM Reverse Proxy ──http:8080──> event-invitation-portal
                                                         ├─ /app/data   ← ./docker-data (SQLite)
                                                         └─ /app/images ← /volume4/Bigboy/docker/invitation-image
```

## 1. Chuẩn bị (một lần)

1. Bật **Container Manager** trong Package Center và bật **SSH** (Control Panel → Terminal & SNMP).
2. Copy source lên NAS, ví dụ `/volume4/Bigboy/docker/invitation-portal/`. Không cần copy
   `node_modules/`, `.venv-cutout/`, `.cutout-models/`, `data/`, `dist/`: image tự cài lại trên Linux.
3. Tạo thư mục ảnh: `sudo mkdir -p /volume4/Bigboy/docker/invitation-image`
4. Tạo `.env` cạnh `compose.yaml` (quyền `chmod 600 .env`):

```dotenv
ADMIN_USERNAME=manulife
ADMIN_PASSWORD=<mật khẩu mạnh>
ADMIN_DELETE_PASSWORD=<mật khẩu cấp 2 để import và xóa nhân viên>
BFL_API_KEY=<API key từ dashboard.bfl.ai>
# Tùy chọn
HOST_PORT=8080
PORTRAIT_CONCURRENCY=4
CUTOUT_WORKERS=2          # ~300–500 MB RAM mỗi worker
# PUID=1026               # chạy bằng user DSM thay vì root (xem lệnh `id`)
# PGID=100
```

## 2. Chạy

```sh
cd /volume4/Bigboy/docker/invitation-portal
sudo docker compose up -d --build
sudo docker compose logs -f        # chờ dòng "Bộ tách nền đã sẵn sàng."
```

Lần build đầu mất vài phút (npm, thư viện Python, model U²-Net-P). Kiểm tra: `http://<IP-NAS>:8080/healthz`.
Nếu DSM báo không có `docker compose`, dùng `sudo docker-compose up -d --build`.

Cập nhật code: copy source mới rồi chạy lại đúng lệnh trên. Dữ liệu và ảnh nằm ngoài container nên được giữ.

## 3. HTTPS qua DSM Reverse Proxy

Control Panel → Login Portal → Advanced → **Reverse Proxy** → Create:

| Mục | Giá trị |
| --- | --- |
| Source | HTTPS, hostname `thumoi.<domain>`, port 443 |
| Destination | HTTP, `localhost`, port `8080` |
| Custom Header | Create → *WebSocket* không cần; thêm `X-Forwarded-Proto` = `$scheme` |
| Advanced Settings | Proxy connection / send / read timeout: **300** giây |

Timeout mặc định 60 s không đủ: một lượt tạo chân dung có thể xếp hàng ~90 s + gọi BFL ~170 s.
Gắn chứng chỉ Let's Encrypt tại Control Panel → Security → Certificate. Compose đã bật `TRUST_PROXY=1`
nên cookie đăng nhập có cờ `Secure` và kiểm tra Origin dùng đúng `https://`.

Sự cố thường gặp:
- Đăng nhập báo **"Origin không được phép"** (403): thêm Custom Header `X-Forwarded-Host` = `$host`.
- Upload ảnh lớn bị lỗi 413 ở proxy: kiểm tra giới hạn body của DSM Reverse Proxy.
- Tạo ảnh báo hết thời gian sau đúng 60 s: chưa tăng timeout của Reverse Proxy.

## 4. Lưu ảnh

- File đặt tên theo SHA-256: `invitation-image/<2 ký tự đầu>/<hash>.png|jpg`. Cùng nội dung ⇒ cùng file, không ghi đè.
- Gồm ảnh gốc khách tải lên, chân dung AI, ảnh tách nền, nền và thiệp hoàn chỉnh.
- Ảnh vẫn chỉ xem được qua `/api/assets/<hash>` sau khi đăng nhập; thư mục không được public.
- Lần đầu chạy với SQLite cũ có ảnh BLOB, server tự chuyển ảnh ra file rồi `VACUUM`.

## 5. Sao lưu

```sh
sudo docker compose exec app node docker/backup-db.mjs      # → docker-data/backups/, giữ 14 bản
```

Đặt lệnh trên trong **Task Scheduler** (hằng đêm), sau đó dùng **Hyper Backup** cho `docker-data/backups/`
và `/volume4/Bigboy/docker/invitation-image/`. Không copy trực tiếp file `.sqlite` khi app đang chạy.

## 6. Vận hành

| Việc | Lệnh |
| --- | --- |
| Xem log | `sudo docker compose logs -f --tail 200` |
| Khởi động lại | `sudo docker compose restart` (phiên đăng nhập trong RAM sẽ mất) |
| Dừng | `sudo docker compose down` (không thêm `-v`) |
| Reset toàn bộ dữ liệu | `docker compose down`, xóa `docker-data/` và các thư mục 2 ký tự trong `invitation-image/`, rồi `up -d`. Không hoàn tác được |

Lưu ý: SQLite chỉ một container ghi. Không chạy nhiều bản sao (`--scale`). Không đặt `docker-data` trên ổ mạng SMB/NFS.
