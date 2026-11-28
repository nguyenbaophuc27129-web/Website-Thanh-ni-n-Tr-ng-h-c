#!/usr/bin/env bash
# Deploy API minigame UAV trên máy chủ — chạy sau khi đã có secrets/minigame.env.
# Chỉ cần: cd /root/Website-Thanh-ni-n-Tr-ng-h-c && git pull --ff-only && bash minigame-uav/api/deploy-on-server.sh
set -e
cd /root/Website-Thanh-ni-n-Tr-ng-h-c

if [ ! -f secrets/minigame.env ]; then
  echo "Thiếu secrets/minigame.env — hãy tạo trước theo hướng dẫn."
  exit 1
fi

# Lấy mật khẩu role uav_app từ DATABASE_URL trong secret (không lặp mật khẩu lần 2)
PW=$(grep '^DATABASE_URL=' secrets/minigame.env | sed -E 's#.*://uav_app:([^@]+)@.*#\1#')
if [ -z "$PW" ]; then
  echo "Không đọc được mật khẩu từ DATABASE_URL trong secrets/minigame.env"
  exit 1
fi

echo "== 1/4 Tạo role + database =="
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 -v app_pw="$PW" < minigame-uav/api/setup-db.sql

echo "== 2/4 Nạp schema =="
docker compose exec -T db psql -U postgres -d uav_minigame -v ON_ERROR_STOP=1 < minigame-uav/api/schema.sql

echo "== 3/4 Build + chạy API =="
docker compose up -d --build minigame-api
docker compose restart proxy

echo "== 4/4 Kiểm tra =="
docker compose ps minigame-api
docker compose logs minigame-api --tail 5 || true
sleep 2
echo "--- API status qua HTTPS (mong đợi state closed):"
curl -s --max-time 10 https://uav.thanhnientruonghoc.io.vn/api/status || echo "(curl không có hoặc chưa truy cập được — thử lại từ máy mình)"
echo ""
echo "XONG. Mở https://uav.thanhnientruonghoc.io.vn sẽ thấy overlay 'Sự kiện chưa mở' + đếm ngược."
