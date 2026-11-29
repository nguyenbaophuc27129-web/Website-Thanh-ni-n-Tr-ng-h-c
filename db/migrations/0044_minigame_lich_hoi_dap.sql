-- 0044: Lịch cửa nhận câu hỏi hỏi đáp (tọa đàm) của từng minigame — chạy riêng với lịch chơi game.
-- null = luôn nhận câu hỏi khi game không nháp (giữ nguyên hành vi cũ).
alter table minigame_games
  add column if not exists qna_opens_at timestamptz,
  add column if not exists qna_closes_at timestamptz;

alter table minigame_games drop constraint if exists minigame_games_qna_schedule_chk;
alter table minigame_games
  add constraint minigame_games_qna_schedule_chk
  check (qna_opens_at is null or qna_closes_at is null or qna_opens_at < qna_closes_at);
