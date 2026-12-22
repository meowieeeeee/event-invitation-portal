#!/usr/bin/env bash
# Setup Event Invitation Portal trên laptop Linux (Ubuntu/Debian/Mint/Pop!_OS).
# Chạy trong thư mục dự án:  bash scripts/laptop-setup.sh
# Idempotent: chạy lại an toàn (chỉ rebuild + restart container).
set -euo pipefail

cd "$(dirname "$0")/.."
PROJECT_DIR="$(pwd)"
COMPOSE=(docker compose -f compose.yaml -f compose.laptop.yaml)

log()  { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m  %s\n' "$*" >&2; }
die()  { printf '\033[1;31mxx\033[0m  %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || die "Chạy bằng user thường (script tự gọi sudo khi cần)."
command -v apt-get >/dev/null || die "Script hỗ trợ distro dùng apt. Distro khác: cài Docker thủ công rồi chạy: ${COMPOSE[*]} up -d --build"
[ -f compose.yaml ] && [ -f compose.laptop.yaml ] || die "Không thấy compose.yaml / compose.laptop.yaml trong $PROJECT_DIR"

# ---- 1. Docker Engine + compose plugin ----
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  log "Cài Docker Engine (repo chính thức docker.com)"
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh
  sudo sh /tmp/get-docker.sh
  rm -f /tmp/get-docker.sh
fi
sudo systemctl enable --now docker containerd
if ! id -nG "$USER" | grep -qw docker; then
  sudo usermod -aG docker "$USER"
  warn "Đã thêm $USER vào nhóm docker; lần này dùng sudo, đăng nhập lại để bỏ sudo."
fi
DOCKER_SUDO=""; docker info >/dev/null 2>&1 || DOCKER_SUDO="sudo"

# ---- 2. Laptop thành server: gập máy không sleep, không tự suspend ----
log "Tắt sleep khi gập máy / idle"
sudo mkdir -p /etc/systemd/logind.conf.d
sudo tee /etc/systemd/logind.conf.d/99-portal-server.conf >/dev/null <<'CONF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
IdleAction=ignore
CONF
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null
sudo systemctl reload systemd-logind 2>/dev/null || warn "Reload logind thất bại; khởi động lại máy để áp dụng."

# ---- 3. Cấu hình .env + thư mục dữ liệu ----
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  warn "Đã tạo .env từ .env.example — điền BFL_API_KEY và ĐỔI ADMIN_PASSWORD rồi chạy lại script."
  exit 1
fi
grep -q '^ADMIN_PASSWORD=Manulife1$' .env && warn "ADMIN_PASSWORD vẫn là mật khẩu mẫu — nên đổi trước khi public."
grep -q '^BFL_API_KEY=.\+' .env || warn "BFL_API_KEY trống — tạo chân dung AI sẽ lỗi."
grep -q '^ADMIN_DELETE_PASSWORD=.\+' .env || warn "ADMIN_DELETE_PASSWORD trống — không import, không xóa được nhân viên trên dashboard."
chmod 600 .env
mkdir -p docker-data docker-images

# ---- 4. Firewall (nếu ufw đang bật) ----
HOST_PORT="$(grep -E '^HOST_PORT=' .env | cut -d= -f2 || true)"; HOST_PORT="${HOST_PORT:-8080}"
if command -v ufw >/dev/null && sudo ufw status | grep -q 'Status: active'; then
  log "Mở cổng $HOST_PORT/tcp trên ufw (chỉ mạng LAN)"
  sudo ufw allow from 192.168.0.0/16 to any port "$HOST_PORT" proto tcp
  sudo ufw allow from 10.0.0.0/8 to any port "$HOST_PORT" proto tcp
fi

# ---- 5. Build + chạy ----
log "Build và khởi động container (lần đầu ~5-10 phút)"
$DOCKER_SUDO "${COMPOSE[@]}" up -d --build --remove-orphans

log "Chờ healthcheck"
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:${HOST_PORT}/healthz" >/dev/null 2>&1; then
    IP="$(hostname -I | awk '{print $1}')"
    log "Portal chạy OK: http://${IP}:${HOST_PORT}  (dashboard: /dashboard)"
    exit 0
  fi
  sleep 3
done
$DOCKER_SUDO "${COMPOSE[@]}" logs --tail 80 app
die "Healthcheck không qua sau 3 phút — xem log ở trên."
