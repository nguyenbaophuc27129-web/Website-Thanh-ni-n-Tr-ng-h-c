-- 0043: Module MINIGAME dùng chung (mỗi sự kiện = 1 bản ghi minigame_games có `code`)
-- Chỉ TẠO MỚI các bảng minigame_*, không đụng bảng nào có sẵn (kể cả quiz_*) → an toàn khi deploy, chạy lại không lỗi.
-- Máy chủ phát từng câu một, tự chấm điểm / thời gian; mỗi SĐT chỉ 1 lượt / game (unique index).

create table if not exists minigame_games (
  id bigint generated always as identity primary key,
  -- Mã dùng trong URL /api/minigame/{code}; 'quan-tri' bị chặn vì trùng đường dẫn API quản trị
  code varchar(50) not null unique check (code ~ '^[a-z0-9][a-z0-9-]{1,48}$' and code <> 'quan-tri'),
  title varchar(255) not null,
  status varchar(10) not null default 'DRAFT' check (status in ('DRAFT','OPEN','CLOSED')),
  seconds_per_question smallint not null default 20 check (seconds_per_question between 5 and 300),
  points_per_correct smallint not null default 100 check (points_per_correct between 0 and 10000),
  speed_bonus_max smallint not null default 50 check (speed_bonus_max between 0 and 10000),
  leaderboard_size smallint not null default 20 check (leaderboard_size between 1 and 200),
  -- Lịch cổng (null = không giới hạn, mở/đóng thủ công bằng `status`); chỉ có tác dụng khi status = 'OPEN'
  opens_at timestamptz,
  closes_at timestamptz,
  created_by_account_id bigint references accounts(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint minigame_games_schedule_chk check (opens_at is null or closes_at is null or opens_at < closes_at)
);

create table if not exists minigame_questions (
  id bigint generated always as identity primary key,
  game_id bigint not null references minigame_games(id) on delete cascade,
  position integer not null default 0,
  stem text not null,
  options jsonb not null,               -- mảng 2..6 chuỗi (kiểm ở máy chủ)
  correct_index smallint not null check (correct_index >= 0),
  created_at timestamptz not null default now()
);
create index if not exists minigame_questions_game_idx on minigame_questions(game_id, position, id);

create table if not exists minigame_plays (
  id bigint generated always as identity primary key,
  game_id bigint not null references minigame_games(id) on delete cascade,
  player_name varchar(150) not null,
  player_school varchar(255) not null,
  player_phone varchar(15) not null,     -- đã chuẩn hoá: 0xxxxxxxxx (10 số)
  access_token varchar(64) not null,     -- SHA-256 hex của mã bí mật lượt chơi
  question_order bigint[] not null,      -- thứ tự câu máy chủ xáo khi bắt đầu
  current_index smallint not null default 0,
  question_started_at timestamptz,       -- lúc máy chủ phát câu hiện tại
  answers jsonb not null default '[]'::jsonb,  -- [{questionId, choice|null, correct, secLeft, gained, at}]
  correct_count smallint not null default 0,
  score integer not null default 0,
  duration_ms integer not null default 0,      -- tổng thời gian trả lời (đồng hồ máy chủ)
  away_count smallint not null default 0,      -- số lần rời màn hình (trình duyệt tự báo — chỉ tham khảo)
  status varchar(12) not null default 'IN_PROGRESS' check (status in ('IN_PROGRESS','FINISHED')),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index if not exists minigame_plays_phone_uniq on minigame_plays(game_id, player_phone);
create index if not exists minigame_plays_rank_idx on minigame_plays(game_id, status, correct_count desc, duration_ms, finished_at);

create table if not exists minigame_qna (
  id bigint generated always as identity primary key,
  game_id bigint not null references minigame_games(id) on delete cascade,
  author_name varchar(150) not null,
  author_school varchar(255) not null,
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists minigame_qna_game_idx on minigame_qna(game_id, created_at desc);
