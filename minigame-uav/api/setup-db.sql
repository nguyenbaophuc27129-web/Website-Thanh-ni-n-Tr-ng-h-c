-- ============================================================
-- TẠO ROLE + DATABASE CHO MINIGAME UAV (chạy 1 lần, chạy lại an toàn)
-- Mật khẩu role KHÔNG lưu trong git — truyền qua biến psql app_pw
-- (trùng với DATABASE_URL trong secrets/minigame.env):
--
--   docker compose exec -T db psql -U postgres -v app_pw="<MẬT KHẨU>" \
--     < minigame-uav/api/setup-db.sql
--   docker compose exec -T db psql -U postgres -d uav_minigame \
--     < minigame-uav/api/schema.sql
-- ============================================================

-- Tạo role ứng dụng nếu chưa có
select format('create role uav_app login password %L', :'app_pw')
where not exists (select 1 from pg_roles where rolname = 'uav_app') \gexec

-- Đồng bộ mật khẩu theo secrets/minigame.env (luôn chạy)
alter role uav_app login password :'app_pw';

-- Tạo database riêng nếu chưa có (dữ liệu minigame tách khỏi web chính,
-- xoá sạch sau sự kiện = drop database)
select 'create database uav_minigame owner uav_app encoding ''UTF8'' template template0'
where not exists (select 1 from pg_database where datname = 'uav_minigame') \gexec
