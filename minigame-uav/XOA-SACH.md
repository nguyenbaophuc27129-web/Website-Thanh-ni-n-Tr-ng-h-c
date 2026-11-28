# Xoá sạch minigame UAV sau sự kiện (30/11/2026)

Toàn bộ thứ mới của minigame gói gọn trong **1 service compose + 1 database + 1 thư mục**,
không đụng gì tới web chính (Next.js). Xoá sạch theo thứ tự dưới đây, chạy trên máy chủ
trong thư mục repo `/root/Website-Thanh-ni-n-Tr-ng-h-c`.

> Nếu muốn giữ trang (chỉ xoá dữ liệu để chuẩn bị sự kiện khác) thì **dừng lại sau bước 1**,
> hoặc xoá dữ liệu ngay trong trang quản trị `admin.html` (nút "Xoá dữ liệu người chơi & đăng ký").

## 1. Xoá dữ liệu trong database

```bash
cd /root/Website-Thanh-ni-n-Tr-ng-h-c
docker compose exec -T db psql -U postgres -d uav_minigame <<'SQL'
delete from players;
delete from registrations;
delete from questions;
delete from quiz_questions;
SQL
```

## 2. Gỡ service API + block Caddy của minigame

Sửa repo (trên máy làm việc), rồi commit + push:

- `docker-compose.yml`: xoá service `minigame-api` (khối có comment "API minigame Workshop UAV").
- `deploy/Caddyfile`: trong block `https://uav.<DOMAIN>` xoá `handle /api/* { ... }`
  (giữ lại file_server như cũ nếu muốn giữ trang tĩnh; xoá cả block thì trang tĩnh cũng tắt).
- Xoá thư mục `minigame-uav/api/` (API server) — phần web tĩnh còn lại tuỳ muốn giữ hay xoá.

Trên máy chủ:

```bash
cd /root/Website-Thanh-ni-n-Tr-ng-h-c
git pull --ff-only
docker compose up -d --remove-orphans   # gỡ container minigame-api
docker compose restart proxy            # nạp Caddyfile mới
```

## 3. Xoá database + role trong PostgreSQL

```bash
docker compose exec -T db psql -U postgres <<'SQL'
drop database if exists uav_minigame;
drop role if exists uav_app;
SQL
```

## 4. Xoá secret + thu hồi

```bash
rm -f secrets/minigame.env
```

- Toàn bộ dữ liệu minigame giờ không còn trên máy chủ.
- Project Supabase cũ (nếu còn) xoá luôn trên dashboard Supabase — không dùng nữa.
- Mật khẩu chị Na dùng cho minigame không dùng ở đâu khác — không cần thu hồi thêm.

## Kiểm tra lại

```bash
docker compose ps                  # không còn minigame-api
docker compose logs proxy --tail 20
```

- `https://thanhnientruonghoc.io.vn` — web chính chạy bình thường.
- `https://uav.thanhnientruonghoc.io.vn` — tuỳ bước 2: vẫn mở trang tĩnh (bảng vàng trắng)
  hoặc không truy cập được nếu xoá cả block.
