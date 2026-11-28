-- ============================================================
-- SCHEMA DATABASE "uav_minigame" — MINIGAME WORKSHOP UAV 2026
-- Chạy trong database uav_minigame với quyền superuser:
--   docker compose exec -T db psql -U postgres -d uav_minigame < minigame-uav/api/schema.sql
-- Idempotent: chạy lại nhiều lần đều an toàn (tạo nếu chưa có).
-- Xoá sạch sau sự kiện: xem minigame-uav/XOA-SACH.md
-- ============================================================

-- ---------- Kết quả thi ----------
-- Unique index theo 9 SỐ CUỐI SĐT (084/+84 đều khớp) → mỗi người thi 1 lần,
-- chặn ở mức database. SĐT null được phép (không vi phạm unique).
create table if not exists players (
  id               bigserial primary key,
  name             text not null,
  school           text not null,
  phone            text,
  correct_count    int not null default 0,
  total_questions  int not null default 0,
  duration_seconds int not null default 0,
  score            int not null default 0,
  violations       int not null default 0,   -- số lần rời màn hình khi thi
  answer_log       jsonb,                     -- nhật ký từng lần chọn đáp án
  created_at       timestamptz not null default now()
);

create unique index if not exists players_phone9_uq
  on players (right(regexp_replace(phone, '\D', '', 'g'), 9));

-- Index cho bảng vàng: số câu đúng cao nhất, nhanh hơn, sớm hơn (Kế hoạch 5.3)
create index if not exists players_lb_idx
  on players (correct_count desc, duration_seconds asc, created_at asc);

-- ---------- Bộ đếm đăng ký tham dự (kiểu Kahoot cho LIVE) ----------
create table if not exists registrations (
  id         bigserial primary key,
  name       text not null,
  school     text not null,
  phone      text,
  created_at timestamptz not null default now()
);

create unique index if not exists registrations_phone9_uq
  on registrations (right(regexp_replace(phone, '\D', '', 'g'), 9));

-- ---------- Câu hỏi sinh viên gửi về tọa đàm ----------
create table if not exists questions (
  id         bigserial primary key,
  name       text not null,
  school     text not null,
  content    text not null,
  created_at timestamptz not null default now()
);

create index if not exists questions_created_idx on questions (created_at desc);

-- ---------- Bộ câu hỏi minigame (Ban Tổ chức tự quản ở admin.html) ----------
create table if not exists quiz_questions (
  id         bigserial primary key,
  q          text not null,
  a1         text not null,
  a2         text not null,
  a3         text,
  a4         text,
  c          int not null default 0,  -- index đáp án đúng: 0=A … 3=D
  created_at timestamptz not null default now()
);

-- ---------- Tài khoản quản trị (scrypt) ----------
-- Hash ban đầu cho chị Na (seed 1 lần, chạy lại không đè mật khẩu đã đổi).
create table if not exists admin_users (
  email         text primary key,
  password_hash text not null,  -- scrypt$N$salt_hex$hash_hex
  created_at    timestamptz not null default now()
);

insert into admin_users (email, password_hash) values
  ('mguyenngocanh@gmail.com',
   'scrypt$16384$83a35eca8baa8eec23fa09e6964961ae$3acf2888304644a1abdb5baf9454fa3c3cbf2cc962ecdaf15956eb52700487c85d74897314fcc23516a13767f8dcd2a895457faf4f94c5b85a58654df8efe66f')
on conflict (email) do nothing;

-- ---------- Cổng mở/đóng sự kiện ----------
-- id luôn = 1. opens_at/closes_at null → coi như đang đóng (an toàn).
create table if not exists settings (
  id         int primary key default 1 check (id = 1),
  opens_at   timestamptz,
  closes_at  timestamptz,
  updated_at timestamptz not null default now()
);

-- Lịch mặc định chốt với Ban Tổ chức: mở 07:00, đóng 23:59 ngày 30/11/2026 (+07)
insert into settings (id, opens_at, closes_at) values
  (1, '2026-11-30T07:00:00+07:00', '2026-11-30T23:59:00+07:00')
on conflict (id) do nothing;

-- ---------- Phân quyền cho role ứng dụng uav_app ----------
-- API (uav_app) được toàn quyền dữ liệu minigame trong database này;
-- role khác không có quyền gì (không RLS cần thiết — chỉ ứng dụng nối được).
grant usage on schema public to uav_app;

grant select, insert on players       to uav_app;
grant select, insert on registrations to uav_app;
grant select, insert on questions     to uav_app;
grant select, insert, update, delete on quiz_questions to uav_app;
grant select on admin_users           to uav_app;
grant select, update on settings      to uav_app;

grant usage, select on all sequences in schema public to uav_app;
