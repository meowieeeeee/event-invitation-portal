# Deploy lên laptop Linux (Dell Latitude 5430 — i7, 32 GB RAM, 256 GB SSD)

Cùng image Docker với bản NAS; `compose.laptop.yaml` chỉ ghi đè tài nguyên và nơi lưu ảnh.
NAS vẫn giữ vai trò HTTPS (DSM Reverse Proxy) — chỉ đổi đích sang IP laptop.

```
Trình duyệt ──https──> DSM Reverse Proxy (NAS) ──http:8080──> Laptop: event-invitation-portal
                                                               ├─ /app/data   ← ./docker-data   (SQLite, SSD)
                                                               └─ /app/images ← ./docker-images (SSD)
```

| | NAS | Laptop |
| --- | --- | --- |
| RAM container | 1,8 GB | 28 GB |
| `CUTOUT_WORKERS` × threads | 2 × 2 | 8 × 1 |
| `PORTRAIT_CONCURRENCY` / queue | 4 / 40 | 20 / 150 |

## 1. Lấy source

```sh
git clone https://github.com/meowieeeeee/event-invitation-portal.git ~/event-invitation-portal
cd ~/event-invitation-portal
```

Copy `.env` từ NAS/máy dev sang (hoặc để script tạo từ `.env.example` rồi điền `BFL_API_KEY`, đổi `ADMIN_PASSWORD`). Đặt thêm `ADMIN_DELETE_PASSWORD` (mật khẩu cấp 2) để import và xóa được nhân viên trên dashboard.

## 2. Chạy setup (một lần, chạy lại khi cập nhật code)

```sh
bash scripts/laptop-setup.sh
```

Script: cài Docker → tắt sleep khi gập máy/idle → kiểm tra `.env` → mở cổng trên ufw (chỉ LAN) →
`docker compose -f compose.yaml -f compose.laptop.yaml up -d --build` → chờ `/healthz`.

Cập nhật code: `git pull && bash scripts/laptop-setup.sh`.

## 3. Chuyển dữ liệu từ NAS (nếu đã có khách dùng)

Dừng container trên NAS trước để SQLite nhất quán, rồi trên laptop:

```sh
docker compose -f compose.yaml -f compose.laptop.yaml down
rsync -a <user>@<IP-NAS>:/volume4/Bigboy/docker/invitation-portal/docker-data/ ./docker-data/
rsync -a <user>@<IP-NAS>:/volume4/Bigboy/docker/invitation-image/ ./docker-images/
bash scripts/laptop-setup.sh
```

## 4. Trỏ HTTPS về laptop

1. Đặt IP tĩnh cho laptop (DHCP reservation trên router), ví dụ `192.168.1.50`. Ưu tiên cắm dây LAN.
2. DSM → Reverse Proxy → sửa rule `thumoi.<domain>`: **Destination** = `HTTP`, `192.168.1.50`, `8080`.
   Giữ timeout 300 s và header `X-Forwarded-Proto`.
3. Dừng container trên NAS: `sudo docker compose down` (tránh 2 bản ghi cùng lúc).

## 5. Lưu ý phần cứng

- BIOS (F2) → Power → **Battery Charge Configuration = Primarily AC Use** — tránh phồng pin khi cắm sạc 24/7.
- Để laptop nơi thoáng, mở nắp hoặc kê cao khi tải nặng (tách nền dùng CPU 100%).
- SSD 256 GB: mỗi khách ~5–15 MB ảnh → 1000 khách ≈ 15 GB. Kiểm tra: `df -h . && du -sh docker-images`.
- Theo dõi: `docker stats event-invitation-portal`, log: `docker compose -f compose.yaml -f compose.laptop.yaml logs -f`.
