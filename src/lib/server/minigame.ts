import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { effectivePermissions, hasPerm } from "@/lib/permissions";
import { ruleModerate } from "@/lib/ai-moderation";
import { writeAuditLogs } from "@/lib/server/audit";
import { clientIpOf, ipRateKey } from "@/lib/server/client-ip";
import { PublicActionError, enforceRate, optionalText, requiredText, type Queryable } from "@/lib/server/public-actions";
import { isStaffSession, sessionOfRequest } from "@/lib/server/require-session";
import type { SessionDto } from "@/lib/server/auth";

/**
 * Minigame dùng chung (mỗi sự kiện = 1 dòng minigame_games, nhận diện bằng `code`).
 *  - Công khai: máy chủ phát từng câu một, tự chấm điểm / thời gian bằng đồng hồ DB; trình duyệt
 *    không bao giờ nhận đáp án đúng của câu chưa trả lời. Mỗi lượt có mã bí mật (DB chỉ lưu SHA-256).
 *  - Quản trị: chỉ cán bộ có quyền `minigame.manage` (hoặc toàn quyền "*"), mọi thao tác ghi audit.
 * Dữ liệu tách riêng khỏi thi trực tuyến (quiz_*).
 */

// ── Hằng số (đổi ở đây, không rải trong code) ──

/** Mã game trùng đường dẫn API quản trị — không được dùng làm `code` (migration 0043 cũng CHECK) */
export const RESERVED_CODES: readonly string[] = ["quan-tri"];
const CODE_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

/** Bù trễ mạng: trả lời quá hạn + mức này mới bị tính là hết giờ */
const LATENCY_GRACE_MS = 3000;
/** Cửa sổ đếm giới hạn tần suất */
const RATE_WINDOW_MS = 10 * 60_000;
/**
 * Bắt đầu / tiếp tục lượt: theo IP thật, theo SĐT, trần chung theo game.
 * Mức theo IP phải đủ cho cả hội trường (~500 người) dùng chung 1 IP Wi-Fi, kể cả tải lại trang.
 */
const START_PER_IP = 3000;
const START_PER_PHONE = 10;
const START_PER_GAME = 5000;
/** Gửi hỏi đáp: theo IP (cả hội trường chung 1 IP), trần chung theo game */
const QNA_PER_IP = 500;
const QNA_PER_GAME = 1000;
/** Bảng vàng công khai giữ trong bộ nhớ (300 máy cùng poll) */
const BOARD_CACHE_TTL_MS = 10_000;
const BOARD_CACHE_MAX_ENTRIES = 200;
/** Trần số lần rời màn hình ghi nhận (trình duyệt tự báo, chỉ tham khảo) */
const MAX_AWAY_COUNT = 1000;
/** Giới hạn thân yêu cầu JSON (ký tự) */
const MAX_BODY_CHARS = 64_000;

const NAME_MAX = 150;
const SCHOOL_MAX = 255;
const QNA_MIN = 5;
const QNA_MAX = 2000;
const TITLE_MAX = 255;
const STEM_MAX = 2000;
const OPTION_MAX = 500;
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 6;
const POSITION_MAX = 1_000_000;

const GAME_STATUSES = ["DRAFT", "OPEN", "CLOSED"] as const;
type GameStatus = (typeof GAME_STATUSES)[number];
/** Trạng thái hiệu lực = trạng thái lưu + lịch mở/đóng (xem effectiveState) */
type EffectiveState = GameStatus | "UPCOMING";

/** Múi giờ hiển thị / lịch (giờ Việt Nam) */
const VN_TIMEZONE = "Asia/Ho_Chi_Minh";

/** Mã lỗi Postgres: vi phạm unique */
const PG_UNIQUE_VIOLATION = "23505";

/**
 * Thứ tự xếp hạng: đúng nhiều → ít thời gian → về đích sớm → id (để thứ hạng luôn xác định).
 * RANK_BEFORE_SQL đếm số lượt đứng TRƯỚC 1 lượt theo đúng tiêu chí này — hai hằng phải đổi cùng nhau.
 */
const RANK_ORDER = "correct_count DESC, duration_ms ASC, finished_at ASC, id ASC";
const RANK_BEFORE_SQL = `SELECT (count(*) + 1)::int AS rank FROM minigame_plays
  WHERE game_id = $1 AND status = 'FINISHED' AND (
    correct_count > $2 OR (correct_count = $2 AND (
      duration_ms < $3 OR (duration_ms = $3 AND (
        finished_at < $4 OR (finished_at = $4 AND id < $5)))))
  )`;

// ── Tiện ích chung ──

/** Truy vấn ngoài transaction, cùng dạng client của withTransaction */
const direct: Queryable = { query: async (text, params) => ({ rows: await query(text, params) }) };

async function rowsOf<T>(db: Queryable, text: string, params: unknown[] = []): Promise<T[]> {
  return ((await db.query(text, params)) as { rows: T[] }).rows;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Mã bí mật lượt chơi — chỉ trả cho người chơi 1 lần, DB chỉ lưu băm */
const newSecret = () => randomBytes(24).toString("base64url");

/** So mã bí mật với băm đã lưu bằng timingSafeEqual */
function secretMatches(storedHash: string, provided: unknown): boolean {
  if (typeof provided !== "string" || !provided || provided.length > 200) return false;
  const a = Buffer.from(sha256(provided));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Bỏ ký tự điều khiển (kể cả NUL — Postgres từ chối) và chuẩn hoá NFC; một dòng thì đổi thành khoảng trắng */
function cleanText(value: unknown, multiline = false): unknown {
  if (typeof value !== "string") return value;
  const s = value.normalize("NFC");
  return multiline
    ? s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    : s.replace(/[\u0000-\u001f\u007f]+/g, " ");
}

const line = (value: unknown, label: string, min: number, max: number) => requiredText(cleanText(value), label, min, max);
const block = (value: unknown, label: string, min: number, max: number) => requiredText(cleanText(value, true), label, min, max);

/** Số nguyên trong khoảng — nhận cả số dạng chuỗi */
function intIn(value: unknown, label: string, min: number, max: number): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
    throw new PublicActionError(`${label} phải là số nguyên từ ${min} đến ${max}.`);
  }
  return n;
}

/** Xáo trộn Fisher-Yates bằng crypto.randomInt (không dùng Math.random) */
function shuffled<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** SĐT Việt Nam → 0 + 9 số (nhận +84 / 84, dấu cách, chấm, gạch, ngoặc) */
export function normalizePhone(raw: unknown): string {
  const invalid = new PublicActionError("Số điện thoại không hợp lệ — nhập số di động Việt Nam 10 số (vd. 0912345678).");
  if (typeof raw !== "string") throw invalid;
  let s = raw.replace(/[\s.\-()]/g, "");
  if (s.startsWith("+84")) s = `0${s.slice(3)}`;
  else if (s.startsWith("84") && s.length === 11) s = `0${s.slice(2)}`;
  if (!/^0[35789]\d{8}$/.test(s)) throw invalid;
  return s;
}

/** Mã game hợp lệ (đúng định dạng, không trùng mã dành riêng) — dùng cho cả công khai và quản trị */
const isValidCode = (code: string) => CODE_RE.test(code) && !RESERVED_CODES.includes(code);

const isUniqueViolation = (e: unknown) => (e as { code?: string } | null)?.code === PG_UNIQUE_VIOLATION;

/** Đọc thân JSON (object) có giới hạn kích thước */
export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY_CHARS) throw new PublicActionError("Dữ liệu gửi lên quá lớn.", 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new PublicActionError("Dữ liệu gửi lên không hợp lệ.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new PublicActionError("Dữ liệu gửi lên không hợp lệ.");
  return parsed as Record<string, unknown>;
}

/** Phản hồi thành công — không cho trình duyệt / CDN giữ lại */
export function okJson(data: Record<string, unknown>) {
  return NextResponse.json({ ok: true, ...data }, { headers: { "Cache-Control": "no-store" } });
}

const GAME_SELECT = `SELECT g.id, g.code, g.title, g.status, g.seconds_per_question, g.points_per_correct,
  g.speed_bonus_max, g.leaderboard_size, g.opens_at, g.closes_at, g.qna_opens_at, g.qna_closes_at,
  g.created_at, g.updated_at,
  (SELECT count(*)::int FROM minigame_questions q WHERE q.game_id = g.id) AS question_count,
  (SELECT count(*)::int FROM minigame_plays p WHERE p.game_id = g.id) AS play_count,
  (SELECT count(*)::int FROM minigame_plays p WHERE p.game_id = g.id AND p.status = 'FINISHED') AS finished_count
  FROM minigame_games g`;

interface GameRow {
  id: string;
  code: string;
  title: string;
  status: GameStatus;
  seconds_per_question: number;
  points_per_correct: number;
  speed_bonus_max: number;
  leaderboard_size: number;
  opens_at: Date | null;
  closes_at: Date | null;
  qna_opens_at: Date | null;
  qna_closes_at: Date | null;
  created_at: Date;
  updated_at: Date;
  question_count: number;
  play_count: number;
  finished_count: number;
}

type ScheduledGame = Pick<GameRow, "status" | "opens_at" | "closes_at">;

/**
 * Trạng thái hiệu lực của game tại thời điểm nowMs — NGUỒN DUY NHẤT cho công khai lẫn quản trị.
 * DRAFT/CLOSED giữ nguyên; OPEN thì xét lịch: chưa tới giờ mở → UPCOMING, quá giờ đóng → CLOSED.
 */
export function effectiveState(game: ScheduledGame, nowMs: number): EffectiveState {
  if (game.status !== "OPEN") return game.status;
  if (game.opens_at && nowMs < new Date(game.opens_at).getTime()) return "UPCOMING";
  if (game.closes_at && nowMs >= new Date(game.closes_at).getTime()) return "CLOSED";
  return "OPEN";
}

/** Thời điểm → ISO (hoặc null) */
const isoOrNull = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null);

/** Trạng thái cửa nhận câu hỏi hỏi đáp (lịch riêng, null = luôn nhận) */
export type QnaState = "UPCOMING" | "OPEN" | "ENDED";
export function qnaStateOf(
  opens: Date | string | null | undefined,
  closes: Date | string | null | undefined,
  nowMs: number,
): QnaState {
  if (opens && nowMs < new Date(opens).getTime()) return "UPCOMING";
  if (closes && nowMs >= new Date(closes).getTime()) return "ENDED";
  return "OPEN";
}

/** "HH:mm ngày dd/MM" theo giờ Việt Nam (cho thông báo chưa tới giờ mở) */
function fmtVnOpenTime(v: Date | string): string {
  const parts = new Intl.DateTimeFormat("vi-VN", {
    timeZone: VN_TIMEZONE, hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(v));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")} ngày ${get("day")}/${get("month")}`;
}

const gameNotFound = () => new PublicActionError("Không tìm thấy minigame.", 404);
const gameNotOpenYet = () => new PublicActionError("Minigame chưa mở — vui lòng quay lại khi chương trình bắt đầu.", 404);

/** Game công khai theo mã — không có / còn nháp → 404 */
async function loadPublicGame(db: Queryable, codeRaw: string): Promise<GameRow> {
  if (!isValidCode(codeRaw)) throw gameNotFound();
  const rows = await rowsOf<GameRow>(db, `${GAME_SELECT} WHERE g.code = $1`, [codeRaw]);
  const game = rows[0];
  if (!game) throw gameNotFound();
  if (game.status === "DRAFT") throw gameNotOpenYet();
  return game;
}

// ── Bảng vàng công khai (có cache bộ nhớ) ──

interface BoardData {
  game: {
    code: string; title: string; secondsPerQuestion: number; pointsPerCorrect: number;
    speedBonusMax: number; questionCount: number;
    /** Lịch cửa nhận câu hỏi hỏi đáp (cache giữ lịch, KHÔNG giữ trạng thái — tính lại lúc trả) */
    qnaOpensAt: string | null; qnaClosesAt: string | null;
  };
  /** Lịch gốc của game — cache giữ lịch chứ KHÔNG giữ trạng thái hiệu lực (tính lại mỗi lần trả) */
  schedule: ScheduledGame;
  stats: { players: number; finished: number };
  leaderboard: { rank: number; name: string; school: string; correctCount: number; total: number; durationMs: number; score: number }[];
}

/** Mục cache: dữ liệu bảng vàng, hoặc lỗi 404 (mã lạ / game nháp) để không dội DB */
const boardCache = new Map<string, { at: number; value: BoardData | PublicActionError }>();

/** Xoá cache bảng vàng — gọi khi quản trị đổi dữ liệu để thấy ngay */
function clearBoardCache() {
  boardCache.clear();
}

async function buildBoard(codeRaw: string): Promise<BoardData | PublicActionError> {
  let game: GameRow;
  try {
    game = await loadPublicGame(direct, codeRaw);
  } catch (e) {
    if (e instanceof PublicActionError && e.status === 404) return e;
    throw e;
  }
  const [stats] = await rowsOf<{ players: number; finished: number }>(
    direct,
    `SELECT count(*)::int AS players, (count(*) FILTER (WHERE status = 'FINISHED'))::int AS finished
     FROM minigame_plays WHERE game_id = $1`,
    [game.id],
  );
  const top = await rowsOf<{
    rank: number; player_name: string; player_school: string; correct_count: number;
    duration_ms: number; score: number; total: number;
  }>(
    direct,
    `SELECT (row_number() OVER (ORDER BY ${RANK_ORDER}))::int AS rank, player_name, player_school, correct_count,
            duration_ms, score, array_length(question_order, 1) AS total
     FROM minigame_plays WHERE game_id = $1 AND status = 'FINISHED'
     ORDER BY ${RANK_ORDER} LIMIT $2`,
    [game.id, game.leaderboard_size],
  );
  return {
    game: {
      code: game.code,
      title: game.title,
      secondsPerQuestion: game.seconds_per_question,
      pointsPerCorrect: game.points_per_correct,
      speedBonusMax: game.speed_bonus_max,
      questionCount: game.question_count,
      qnaOpensAt: isoOrNull(game.qna_opens_at),
      qnaClosesAt: isoOrNull(game.qna_closes_at),
    },
    schedule: { status: game.status, opens_at: game.opens_at, closes_at: game.closes_at },
    stats: { players: stats?.players ?? 0, finished: stats?.finished ?? 0 },
    leaderboard: top.map((r) => ({
      rank: r.rank,
      name: r.player_name,
      school: r.player_school,
      correctCount: r.correct_count,
      total: r.total,
      durationMs: r.duration_ms,
      score: r.score,
    })),
  };
}

/**
 * GET /api/minigame/[code] — thông tin game + bảng vàng (chỉ công bố khi cổng đã đóng), cache ~10 giây theo mã.
 * Trạng thái hiệu lực và serverNow tính LÚC TRẢ (không đóng băng trong cache) để cổng mở đúng giây.
 */
export async function getPublicBoard(codeRaw: string) {
  const { schedule, game, leaderboard, ...rest } = await cachedBoard(codeRaw);
  const nowMs = Date.now();
  const status = effectiveState(schedule, nowMs);
  if (status === "DRAFT") throw gameNotOpenYet();
  return {
    ...rest,
    // Bảng vàng chỉ công bố khi cổng đóng — trước đó trả rỗng để không ai xem trộm qua API
    leaderboard: status === "CLOSED" ? leaderboard : [],
    game: {
      ...game,
      status,
      opensAt: isoOrNull(schedule.opens_at),
      closesAt: isoOrNull(schedule.closes_at),
      qnaStatus: qnaStateOf(game.qnaOpensAt, game.qnaClosesAt, nowMs),
    },
    serverNow: new Date(nowMs).toISOString(),
  };
}

async function cachedBoard(codeRaw: string): Promise<BoardData> {
  const now = Date.now();
  const hit = boardCache.get(codeRaw);
  if (hit && now - hit.at < BOARD_CACHE_TTL_MS) {
    if (hit.value instanceof PublicActionError) throw hit.value;
    return hit.value;
  }
  const value = await buildBoard(codeRaw);
  // Mã lạ cũng được nhớ (chống dội DB) nhưng bộ nhớ có trần
  if (boardCache.size >= BOARD_CACHE_MAX_ENTRIES) {
    for (const [k, v] of boardCache) if (now - v.at >= BOARD_CACHE_TTL_MS) boardCache.delete(k);
    if (boardCache.size >= BOARD_CACHE_MAX_ENTRIES) boardCache.clear();
  }
  boardCache.set(codeRaw, { at: now, value });
  if (value instanceof PublicActionError) throw value;
  return value;
}

// ── Lượt chơi ──

interface PlayRow {
  id: string;
  game_id: string;
  player_name: string;
  access_token: string;
  question_order: string[];
  current_index: number;
  correct_count: number;
  score: number;
  duration_ms: number;
  away_count: number;
  status: "IN_PROGRESS" | "FINISHED";
  finished_at: Date | null;
  /** Thời gian đã trôi qua của câu hiện tại, đo bằng đồng hồ DB */
  elapsed_ms: string | null;
}

/** Cột lượt chơi + thời gian đã trôi của câu hiện tại (đồng hồ DB, tránh lệch giờ giữa web và DB) */
const PLAY_SELECT = `SELECT p.*, floor(extract(epoch FROM (clock_timestamp() - p.question_started_at)) * 1000)::bigint AS elapsed_ms
  FROM minigame_plays p`;

const accessDenied = () => new PublicActionError("Mã lượt chơi không hợp lệ — hãy bắt đầu lại hoặc liên hệ Ban Tổ chức.", 403);

interface QuestionOut {
  id: number;
  index: number;
  stem: string;
  options: string[];
  secondsLeft: number;
}

/** Câu hỏi gửi cho người chơi — KHÔNG có đáp án đúng; đáp án giữ đúng thứ tự gốc */
async function questionOut(db: Queryable, questionId: number, index: number, secondsLeft: number): Promise<QuestionOut> {
  const [q] = await rowsOf<{ id: string; stem: string; options: unknown }>(
    db,
    "SELECT id, stem, options FROM minigame_questions WHERE id = $1",
    [questionId],
  );
  if (!q || !Array.isArray(q.options)) {
    throw new PublicActionError("Câu hỏi không còn tồn tại — vui lòng liên hệ Ban Tổ chức.", 409);
  }
  return { id: Number(q.id), index, stem: q.stem, options: q.options.map(String), secondsLeft };
}

/** Số giây còn lại của câu hiện tại (làm tròn lên, kẹp 0..tối đa) */
const secondsLeftOf = (seconds: number, elapsedMs: number) =>
  Math.min(seconds, Math.max(0, Math.ceil((seconds * 1000 - elapsedMs) / 1000)));

interface ResultOut {
  correctCount: number;
  total: number;
  score: number;
  durationMs: number;
  rank: number;
}

/** Thứ hạng hiện tại của 1 lượt đã kết thúc, theo đúng tiêu chí bảng vàng */
async function resultOf(db: Queryable, play: Pick<PlayRow, "id" | "game_id" | "correct_count" | "score" | "duration_ms" | "finished_at" | "question_order">): Promise<ResultOut> {
  const [r] = await rowsOf<{ rank: number }>(db, RANK_BEFORE_SQL, [
    play.game_id, play.correct_count, play.duration_ms, play.finished_at, play.id,
  ]);
  return {
    correctCount: play.correct_count,
    total: play.question_order.length,
    score: play.score,
    durationMs: play.duration_ms,
    rank: r?.rank ?? 1,
  };
}

/** Trạng thái lượt chơi trả cho trình duyệt (bắt đầu / tiếp tục) — không lộ điểm / số câu đúng khi đang mở */
async function playState(db: Queryable, game: GameRow, play: PlayRow) {
  const base = {
    playId: Number(play.id),
    total: play.question_order.length,
    secondsPerQuestion: game.seconds_per_question,
    progress: { index: play.current_index, awayCount: play.away_count },
    // Chỉ tên (không SĐT / trường) để màn kết quả hiển thị
    player: { name: play.player_name },
  };
  if (play.status === "FINISHED") {
    // Kết quả cá nhân chỉ trả khi game đã đóng — trước đó trả null để không lộ điểm / hạng sớm
    const reveal = effectiveState(game, Date.now()) === "CLOSED";
    return { ...base, question: null, finished: true, result: reveal ? await resultOf(db, play) : null };
  }
  const elapsed = Number(play.elapsed_ms ?? 0);
  const question = await questionOut(
    db,
    Number(play.question_order[play.current_index]),
    play.current_index,
    secondsLeftOf(game.seconds_per_question, elapsed),
  );
  return { ...base, question, finished: false };
}

/** Giới hạn tần suất bắt đầu / tiếp tục lượt chơi */
function enforceStartRates(gameId: string, ip: string | null) {
  enforceRate(`minigame-start:ip:${ipRateKey(ip)}`, START_PER_IP, RATE_WINDOW_MS, "Quá nhiều yêu cầu từ mạng của bạn.");
  enforceRate(`minigame-start:game:${gameId}`, START_PER_GAME, RATE_WINDOW_MS, "Minigame đang quá tải.");
}

/** POST bat-dau — tạo lượt mới ({name, school, phone}) hoặc tiếp tục lượt dở ({playId, token}) */
export async function startPlay(codeRaw: string, body: Record<string, unknown>, ip: string | null) {
  if (body.playId !== undefined || body.token !== undefined) return resumePlay(codeRaw, body, ip);

  const name = line(body.name, "Họ tên", 2, NAME_MAX);
  const school = line(body.school, "Trường", 2, SCHOOL_MAX);
  const phone = normalizePhone(body.phone);

  const game = await loadPublicGame(direct, codeRaw);
  const gate = effectiveState(game, Date.now());
  if (gate === "UPCOMING") {
    throw new PublicActionError(`Minigame chưa đến giờ mở — mở lúc ${fmtVnOpenTime(game.opens_at as Date)}.`, 409);
  }
  if (gate === "CLOSED") throw new PublicActionError("Minigame đã kết thúc.", 409);
  enforceStartRates(game.id, ip);
  enforceRate(`minigame-start:phone:${game.id}:${phone}`, START_PER_PHONE, RATE_WINDOW_MS, "Số điện thoại này thử quá nhiều lần.");

  const token = newSecret();
  const state = await withTransaction(async (client) => {
    const questions = await rowsOf<{ id: string }>(client, "SELECT id FROM minigame_questions WHERE game_id = $1", [game.id]);
    if (questions.length === 0) {
      throw new PublicActionError("Minigame chưa có câu hỏi — vui lòng liên hệ Ban Tổ chức.", 409);
    }
    const order = shuffled(questions.map((q) => Number(q.id)));
    const inserted = await rowsOf<{ id: string }>(
      client,
      `INSERT INTO minigame_plays (game_id, player_name, player_school, player_phone, access_token, question_order, question_started_at)
       VALUES ($1, $2, $3, $4, $5, $6::bigint[], clock_timestamp())
       ON CONFLICT (game_id, player_phone) DO NOTHING RETURNING id`,
      [game.id, name, school, phone, sha256(token), order],
    );
    if (inserted.length === 0) {
      const [existing] = await rowsOf<{ status: string }>(
        client,
        "SELECT status FROM minigame_plays WHERE game_id = $1 AND player_phone = $2",
        [game.id, phone],
      );
      throw new PublicActionError(
        existing?.status === "IN_PROGRESS"
          ? "Số điện thoại này đang có lượt chơi dở trên thiết bị khác — vui lòng liên hệ Ban Tổ chức."
          : "Số điện thoại này đã tham gia thử thách — mỗi người chỉ được thi 1 lần.",
        409,
      );
    }
    const [play] = await rowsOf<PlayRow>(client, `${PLAY_SELECT} WHERE p.id = $1`, [inserted[0].id]);
    return playState(client, game, play);
  });
  return { ...state, token };
}

async function resumePlay(codeRaw: string, body: Record<string, unknown>, ip: string | null) {
  const game = await loadPublicGame(direct, codeRaw);
  const playId = Number(body.playId);
  if (!Number.isInteger(playId) || playId <= 0) throw accessDenied();
  enforceStartRates(game.id, ip);
  const [play] = await rowsOf<PlayRow>(direct, `${PLAY_SELECT} WHERE p.id = $1 AND p.game_id = $2`, [playId, game.id]);
  if (!play || !secretMatches(play.access_token, body.token)) throw accessDenied();
  return playState(direct, game, play);
}

/** POST tra-loi — chấm 1 câu bằng đồng hồ máy chủ, khoá lượt bằng FOR UPDATE */
export async function answerQuestion(codeRaw: string, body: Record<string, unknown>) {
  const playId = Number(body.playId);
  if (!Number.isInteger(playId) || playId <= 0 || typeof body.token !== "string") throw accessDenied();
  const questionId = intIn(body.questionId, "Mã câu hỏi", 1, Number.MAX_SAFE_INTEGER);
  const choice = body.choice === null || body.choice === undefined ? null : intIn(body.choice, "Đáp án", 0, OPTIONS_MAX - 1);
  const away = Math.min(Math.max(Math.trunc(Number(body.awayCount)) || 0, 0), MAX_AWAY_COUNT);

  return withTransaction(async (client) => {
    const game = await loadPublicGame(client, codeRaw);
    const [play] = await rowsOf<PlayRow>(client, `${PLAY_SELECT} WHERE p.id = $1 AND p.game_id = $2 FOR UPDATE OF p`, [playId, game.id]);
    if (!play || !secretMatches(play.access_token, body.token)) throw accessDenied();
    if (play.status !== "IN_PROGRESS") throw new PublicActionError("Lượt chơi này đã kết thúc.", 409);

    const currentId = Number(play.question_order[play.current_index]);
    if (questionId !== currentId) throw new PublicActionError("Câu hỏi không khớp lượt chơi (có thể bạn đang chơi ở tab khác).", 409);
    const [q] = await rowsOf<{ options: unknown; correct_index: number }>(
      client,
      "SELECT options, correct_index FROM minigame_questions WHERE id = $1",
      [currentId],
    );
    if (!q || !Array.isArray(q.options)) throw new PublicActionError("Câu hỏi không còn tồn tại — vui lòng liên hệ Ban Tổ chức.", 409);
    if (choice !== null && choice >= q.options.length) throw new PublicActionError("Đáp án không hợp lệ.");

    const seconds = game.seconds_per_question;
    const elapsedMs = Number(play.elapsed_ms ?? 0);
    const timedOut = choice === null || elapsedMs > seconds * 1000 + LATENCY_GRACE_MS;
    const correct = !timedOut && choice === q.correct_index;
    const secLeft = Math.max(0, seconds - Math.floor(elapsedMs / 1000));
    const gained = correct ? game.points_per_correct + Math.round((secLeft * game.speed_bonus_max) / seconds) : 0;
    const spentMs = Math.min(elapsedMs, seconds * 1000);

    const nextIndex = play.current_index + 1;
    const finished = nextIndex >= play.question_order.length;
    const record = { questionId: currentId, choice: timedOut ? null : choice, correct, secLeft, gained, elapsedMs: spentMs, at: new Date().toISOString() };
    const [updated] = await rowsOf<PlayRow>(
      client,
      `UPDATE minigame_plays SET
         answers = answers || $2::jsonb,
         current_index = $3,
         question_started_at = CASE WHEN $4::boolean THEN NULL ELSE clock_timestamp() END,
         correct_count = correct_count + $5::int,
         score = score + $6::int,
         duration_ms = duration_ms + $7::int,
         away_count = GREATEST(away_count, $8::int),
         status = CASE WHEN $4::boolean THEN 'FINISHED' ELSE status END,
         finished_at = CASE WHEN $4::boolean THEN clock_timestamp() ELSE finished_at END
       WHERE id = $1 RETURNING *`,
      [play.id, JSON.stringify([record]), nextIndex, finished, correct ? 1 : 0, gained, spentMs, away],
    );

    const progress = { index: nextIndex, awayCount: updated.away_count };
    const question = finished
      ? null
      : await questionOut(client, Number(updated.question_order[nextIndex]), nextIndex, seconds);
    // KHÔNG trả đúng/sai, đáp án đúng hay điểm từng câu — chống ghi nhớ đáp án rồi thi lại bằng SĐT khác.
    // Kết quả tổng chỉ trả khi game đã đóng (BTC chốt giờ mới công bố cùng bảng vàng).
    return {
      progress,
      question,
      finished,
      result: finished && effectiveState(game, Date.now()) === "CLOSED" ? await resultOf(client, updated) : null,
    };
  });
}

/** POST hoi-dap — khách gửi câu hỏi cho Ban Tổ chức (trong lịch nhận câu hỏi nếu có đặt) */
export async function submitQna(codeRaw: string, body: Record<string, unknown>, ip: string | null) {
  const name = line(body.name, "Họ tên", 2, NAME_MAX);
  const school = optionalText(cleanText(body.school), "Trường", SCHOOL_MAX) ?? "—";
  const content = block(body.content, "Nội dung câu hỏi", QNA_MIN, QNA_MAX);
  const game = await loadPublicGame(direct, codeRaw);
  // Cửa nhận câu hỏi theo lịch riêng (qna_opens_at/qna_closes_at); không đặt lịch thì luôn nhận
  const qna = qnaStateOf(game.qna_opens_at, game.qna_closes_at, Date.now());
  if (qna === "UPCOMING") {
    throw new PublicActionError(
      `Chưa mở nhận câu hỏi — cửa nhận câu hỏi sẽ mở lúc ${fmtVnOpenTime(game.qna_opens_at as Date)}.`,
      409,
    );
  }
  if (qna === "ENDED") {
    throw new PublicActionError("Đã hết thời gian nhận câu hỏi cho chương trình. Cảm ơn bạn đã quan tâm!", 409);
  }
  enforceRate(`minigame-qna:ip:${ipRateKey(ip)}`, QNA_PER_IP, RATE_WINDOW_MS, "Bạn gửi câu hỏi quá nhiều lần.");
  enforceRate(`minigame-qna:game:${game.id}`, QNA_PER_GAME, RATE_WINDOW_MS, "Hệ thống đang nhận quá nhiều câu hỏi.");
  const verdict = ruleModerate(`${name}\n${content}`);
  if (verdict.verdict !== "CLEAN") {
    throw new PublicActionError(`Nội dung chưa phù hợp để gửi: ${verdict.reason ?? "vi phạm quy tắc cộng đồng"}.`);
  }
  await query("INSERT INTO minigame_qna (game_id, author_name, author_school, content) VALUES ($1, $2, $3, $4)", [
    game.id, name, school, content,
  ]);
  return {};
}

// ── Quản trị ──

/** Quyền quản trị minigame (TW có "*" cũng qua) */
export const MINIGAME_PERM = "minigame.manage";

export interface AdminMeta {
  session: SessionDto;
  ip: string | null;
  userAgent: string | null;
}

/** Kiểm đăng nhập + quyền minigame.manage; trả phiên và thông tin ghi audit */
export async function requireManager(request: Request): Promise<AdminMeta> {
  const session = await sessionOfRequest(request);
  if (!session) throw new PublicActionError("Bạn cần đăng nhập để dùng chức năng này.", 401);
  const perms = effectivePermissions({ role: session.role, contactPosition: session.contactPosition, grantedPerms: session.grantedPerms });
  if (!isStaffSession(session) || !hasPerm(perms, MINIGAME_PERM)) {
    throw new PublicActionError("Bạn không có quyền quản lý minigame.", 403);
  }
  return { session, ip: clientIpOf(request), userAgent: request.headers.get("user-agent") };
}

const gameDto = (g: GameRow) => ({
  id: Number(g.id),
  code: g.code,
  title: g.title,
  status: g.status,
  secondsPerQuestion: g.seconds_per_question,
  pointsPerCorrect: g.points_per_correct,
  speedBonusMax: g.speed_bonus_max,
  leaderboardSize: g.leaderboard_size,
  opensAt: isoOrNull(g.opens_at),
  closesAt: isoOrNull(g.closes_at),
  qnaOpensAt: isoOrNull(g.qna_opens_at),
  qnaClosesAt: isoOrNull(g.qna_closes_at),
  qnaStatus: qnaStateOf(g.qna_opens_at, g.qna_closes_at, Date.now()),
  effectiveStatus: effectiveState(g, Date.now()),
  questionCount: g.question_count,
  playCount: g.play_count,
  finishedCount: g.finished_count,
  createdAt: g.created_at,
  updatedAt: g.updated_at,
});

interface QuestionRow {
  id: string;
  game_id: string;
  position: number;
  stem: string;
  options: unknown;
  correct_index: number;
}

const questionDto = (q: QuestionRow) => ({
  id: Number(q.id),
  gameId: Number(q.game_id),
  position: q.position,
  stem: q.stem,
  options: Array.isArray(q.options) ? q.options.map(String) : [],
  correctIndex: q.correct_index,
});

async function loadAdminGame(db: Queryable, code: string): Promise<GameRow> {
  const [game] = isValidCode(code) ? await rowsOf<GameRow>(db, `${GAME_SELECT} WHERE g.code = $1`, [code]) : [];
  if (!game) throw new PublicActionError("Không tìm thấy minigame.", 404);
  return game;
}

export async function adminListGames() {
  const rows = await rowsOf<GameRow>(direct, `${GAME_SELECT} ORDER BY g.created_at DESC, g.id DESC`);
  return { games: rows.map(gameDto) };
}

interface AdminPlayRow {
  id: string;
  player_name: string;
  player_school: string;
  player_phone: string;
  status: string;
  current_index: number;
  total: number;
  correct_count: number;
  score: number;
  duration_ms: number;
  away_count: number;
  answers: unknown;
  started_at: Date;
  finished_at: Date | null;
}

const ADMIN_PLAY_SELECT = `SELECT id, player_name, player_school, player_phone, status, current_index,
  array_length(question_order, 1) AS total, correct_count, score, duration_ms, away_count, answers, started_at, finished_at
  FROM minigame_plays WHERE game_id = $1
  ORDER BY (status = 'FINISHED') DESC, ${RANK_ORDER}, started_at`;

/** Các lượt chơi kèm thứ hạng (chỉ lượt đã kết thúc có hạng) */
function rankedPlays(rows: AdminPlayRow[]) {
  let rank = 0;
  return rows.map((p) => ({
    id: Number(p.id),
    name: p.player_name,
    school: p.player_school,
    phone: p.player_phone,
    status: p.status,
    rank: p.status === "FINISHED" ? ++rank : null,
    currentIndex: p.current_index,
    total: p.total,
    correctCount: p.correct_count,
    score: p.score,
    durationMs: p.duration_ms,
    awayCount: p.away_count,
    answers: Array.isArray(p.answers) ? p.answers : [],
    startedAt: p.started_at,
    finishedAt: p.finished_at,
  }));
}

export async function adminGetGame(code: string) {
  const game = await loadAdminGame(direct, code);
  const [questions, plays, qna] = await Promise.all([
    rowsOf<QuestionRow>(direct, "SELECT * FROM minigame_questions WHERE game_id = $1 ORDER BY position, id", [game.id]),
    rowsOf<AdminPlayRow>(direct, ADMIN_PLAY_SELECT, [game.id]),
    rowsOf<{ id: string; author_name: string; author_school: string; content: string; created_at: Date }>(
      direct,
      "SELECT id, author_name, author_school, content, created_at FROM minigame_qna WHERE game_id = $1 ORDER BY created_at DESC, id DESC",
      [game.id],
    ),
  ]);
  return {
    game: gameDto(game),
    questions: questions.map(questionDto),
    plays: rankedPlays(plays),
    qna: qna.map((x) => ({ id: Number(x.id), name: x.author_name, school: x.author_school, content: x.content, createdAt: x.created_at })),
  };
}

/** Ghi 1 dòng audit trong transaction của thao tác chính */
function audit(
  client: Queryable, meta: AdminMeta, action: string, entityType: string, entityId: number | null,
  oldValues: unknown, newValues: unknown,
) {
  return writeAuditLogs(
    client,
    [{ accountId: meta.session.accountId, action, entityType, entityId, oldValues, newValues, ip: meta.ip, userAgent: meta.userAgent }],
    "MINIGAME",
  );
}

/** Mốc thời gian lịch: chuỗi ISO có múi giờ (vd. 2026-11-30T07:30:00+07:00); rỗng/null = không đặt */
const ISO_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
function optionalInstant(value: unknown, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new PublicActionError(`${label} không hợp lệ.`);
  const s = value.trim();
  if (!s) return null;
  if (!ISO_INSTANT_RE.test(s) || Number.isNaN(Date.parse(s))) throw new PublicActionError(`${label} không hợp lệ.`);
  return new Date(s).toISOString();
}

async function saveGame(meta: AdminMeta, body: Record<string, unknown>) {
  const code = typeof body.code === "string" ? body.code.trim().toLowerCase() : "";
  if (!CODE_RE.test(code)) {
    throw new PublicActionError("Mã minigame gồm chữ thường, số và dấu gạch ngang (2–49 ký tự, bắt đầu bằng chữ hoặc số).");
  }
  if (RESERVED_CODES.includes(code)) throw new PublicActionError(`Mã "${code}" là mã dành riêng của hệ thống — hãy chọn mã khác.`);
  const status = body.status;
  if (!GAME_STATUSES.includes(status as GameStatus)) throw new PublicActionError("Trạng thái minigame không hợp lệ.");
  const f = {
    title: line(body.title, "Tên minigame", 3, TITLE_MAX),
    secondsPerQuestion: intIn(body.secondsPerQuestion, "Thời gian mỗi câu (giây)", 5, 300),
    pointsPerCorrect: intIn(body.pointsPerCorrect, "Điểm mỗi câu đúng", 0, 10000),
    speedBonusMax: intIn(body.speedBonusMax, "Điểm thưởng tốc độ tối đa", 0, 10000),
    leaderboardSize: intIn(body.leaderboardSize, "Số dòng bảng vàng", 1, 200),
    opensAt: optionalInstant(body.opensAt, "Giờ mở"),
    closesAt: optionalInstant(body.closesAt, "Giờ đóng"),
    qnaOpensAt: optionalInstant(body.qnaOpensAt, "Giờ nhận câu hỏi"),
    qnaClosesAt: optionalInstant(body.qnaClosesAt, "Giờ hết nhận câu hỏi"),
  };
  if (f.opensAt && f.closesAt && Date.parse(f.opensAt) >= Date.parse(f.closesAt)) {
    throw new PublicActionError("Giờ mở phải trước giờ đóng.");
  }
  if (f.qnaOpensAt && f.qnaClosesAt && Date.parse(f.qnaOpensAt) >= Date.parse(f.qnaClosesAt)) {
    throw new PublicActionError("Giờ nhận câu hỏi phải trước giờ hết nhận câu hỏi.");
  }
  const id = body.id === undefined || body.id === null ? null : intIn(body.id, "Mã minigame", 1, Number.MAX_SAFE_INTEGER);

  const savedId = await withTransaction(async (client) => {
    try {
      if (id === null) {
        const [row] = await rowsOf<{ id: string }>(
          client,
          `INSERT INTO minigame_games (code, title, status, seconds_per_question, points_per_correct, speed_bonus_max, leaderboard_size, opens_at, closes_at, qna_opens_at, qna_closes_at, created_by_account_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9::timestamptz, $10::timestamptz, $11::timestamptz, $12) RETURNING id`,
          [code, f.title, status, f.secondsPerQuestion, f.pointsPerCorrect, f.speedBonusMax, f.leaderboardSize, f.opensAt, f.closesAt, f.qnaOpensAt, f.qnaClosesAt, meta.session.accountId],
        );
        await audit(client, meta, "MINIGAME_GAME_CREATE", "minigame_games", Number(row.id), null, { code, ...f, status });
        return Number(row.id);
      }
      const [old] = await rowsOf<GameRow>(client, `${GAME_SELECT} WHERE g.id = $1 FOR UPDATE OF g`, [id]);
      if (!old) throw new PublicActionError("Không tìm thấy minigame.", 404);
      await client.query(
        `UPDATE minigame_games SET code = $2, title = $3, status = $4, seconds_per_question = $5, points_per_correct = $6,
           speed_bonus_max = $7, leaderboard_size = $8, opens_at = $9::timestamptz, closes_at = $10::timestamptz,
           qna_opens_at = $11::timestamptz, qna_closes_at = $12::timestamptz, updated_at = now() WHERE id = $1`,
        [id, code, f.title, status, f.secondsPerQuestion, f.pointsPerCorrect, f.speedBonusMax, f.leaderboardSize, f.opensAt, f.closesAt, f.qnaOpensAt, f.qnaClosesAt],
      );
      await audit(client, meta, "MINIGAME_GAME_UPDATE", "minigame_games", id, gameDto(old), { code, ...f, status });
      return id;
    } catch (e) {
      if (isUniqueViolation(e)) throw new PublicActionError("Mã minigame này đã tồn tại.", 409);
      throw e;
    }
  });
  clearBoardCache();
  const [game] = await rowsOf<GameRow>(direct, `${GAME_SELECT} WHERE g.id = $1`, [savedId]);
  return { game: gameDto(game) };
}

async function saveQuestion(meta: AdminMeta, body: Record<string, unknown>) {
  const gameId = intIn(body.gameId, "Mã minigame", 1, Number.MAX_SAFE_INTEGER);
  const id = body.id === undefined || body.id === null ? null : intIn(body.id, "Mã câu hỏi", 1, Number.MAX_SAFE_INTEGER);
  const stem = block(body.stem, "Nội dung câu hỏi", 1, STEM_MAX);
  if (!Array.isArray(body.options) || body.options.length < OPTIONS_MIN || body.options.length > OPTIONS_MAX) {
    throw new PublicActionError(`Câu hỏi cần từ ${OPTIONS_MIN} đến ${OPTIONS_MAX} đáp án.`);
  }
  const options = body.options.map((o) => line(o, "Đáp án", 1, OPTION_MAX));
  const correctIndex = intIn(body.correctIndex, "Đáp án đúng", 0, options.length - 1);
  const position = body.position === undefined || body.position === null || body.position === ""
    ? null
    : intIn(body.position, "Thứ tự câu", 0, POSITION_MAX);

  const saved = await withTransaction(async (client) => {
    const [game] = await rowsOf<{ id: string }>(client, "SELECT id FROM minigame_games WHERE id = $1 FOR UPDATE", [gameId]);
    if (!game) throw new PublicActionError("Không tìm thấy minigame.", 404);
    if (id === null) {
      const [row] = await rowsOf<QuestionRow>(
        client,
        `INSERT INTO minigame_questions (game_id, position, stem, options, correct_index)
         VALUES ($1, COALESCE($2::int, (SELECT COALESCE(MAX(position), 0) + 1 FROM minigame_questions WHERE game_id = $1)), $3, $4::jsonb, $5)
         RETURNING *`,
        [gameId, position, stem, JSON.stringify(options), correctIndex],
      );
      await audit(client, meta, "MINIGAME_QUESTION_CREATE", "minigame_questions", Number(row.id), null, questionDto(row));
      return row;
    }
    const [old] = await rowsOf<QuestionRow>(client, "SELECT * FROM minigame_questions WHERE id = $1 AND game_id = $2 FOR UPDATE", [id, gameId]);
    if (!old) throw new PublicActionError("Không tìm thấy câu hỏi.", 404);
    const [row] = await rowsOf<QuestionRow>(
      client,
      `UPDATE minigame_questions SET position = COALESCE($3::int, position), stem = $4, options = $5::jsonb, correct_index = $6
       WHERE id = $1 AND game_id = $2 RETURNING *`,
      [id, gameId, position, stem, JSON.stringify(options), correctIndex],
    );
    await audit(client, meta, "MINIGAME_QUESTION_UPDATE", "minigame_questions", id, questionDto(old), questionDto(row));
    return row;
  });
  clearBoardCache();
  return { question: questionDto(saved) };
}

async function deleteQuestion(meta: AdminMeta, body: Record<string, unknown>) {
  const id = intIn(body.id, "Mã câu hỏi", 1, Number.MAX_SAFE_INTEGER);
  await withTransaction(async (client) => {
    const [old] = await rowsOf<QuestionRow>(client, "SELECT * FROM minigame_questions WHERE id = $1 FOR UPDATE", [id]);
    if (!old) throw new PublicActionError("Không tìm thấy câu hỏi.", 404);
    const [{ n }] = await rowsOf<{ n: number }>(client, "SELECT count(*)::int AS n FROM minigame_plays WHERE game_id = $1", [old.game_id]);
    if (n > 0) {
      throw new PublicActionError("Minigame đã có lượt chơi nên không xoá được câu hỏi — hãy xoá các lượt chơi trước, hoặc chỉ sửa nội dung câu.", 409);
    }
    await client.query("DELETE FROM minigame_questions WHERE id = $1", [id]);
    await audit(client, meta, "MINIGAME_QUESTION_DELETE", "minigame_questions", id, questionDto(old), null);
  });
  clearBoardCache();
  return {};
}

async function deletePlay(meta: AdminMeta, body: Record<string, unknown>) {
  const id = intIn(body.id, "Mã lượt chơi", 1, Number.MAX_SAFE_INTEGER);
  await withTransaction(async (client) => {
    const [old] = await rowsOf<{ id: string; game_id: string; player_name: string; status: string; score: number; correct_count: number }>(
      client,
      "DELETE FROM minigame_plays WHERE id = $1 RETURNING id, game_id, player_name, status, score, correct_count",
      [id],
    );
    if (!old) throw new PublicActionError("Không tìm thấy lượt chơi.", 404);
    // Không ghi SĐT vào nhật ký — chỉ thông tin đủ để truy vết
    await audit(client, meta, "MINIGAME_PLAY_DELETE", "minigame_plays", id, {
      gameId: Number(old.game_id), name: old.player_name, status: old.status, score: old.score, correctCount: old.correct_count,
    }, null);
  });
  clearBoardCache();
  return {};
}

async function deleteQna(meta: AdminMeta, body: Record<string, unknown>) {
  const id = intIn(body.id, "Mã câu hỏi", 1, Number.MAX_SAFE_INTEGER);
  await withTransaction(async (client) => {
    const [old] = await rowsOf<{ id: string; game_id: string; author_name: string; content: string }>(
      client,
      "DELETE FROM minigame_qna WHERE id = $1 RETURNING id, game_id, author_name, content",
      [id],
    );
    if (!old) throw new PublicActionError("Không tìm thấy câu hỏi của khán giả.", 404);
    await audit(client, meta, "MINIGAME_QNA_DELETE", "minigame_qna", id, { gameId: Number(old.game_id), name: old.author_name, content: old.content.slice(0, 500) }, null);
  });
  return {};
}

const ADMIN_ACTIONS: Record<string, (meta: AdminMeta, body: Record<string, unknown>) => Promise<Record<string, unknown>>> = {
  saveGame, saveQuestion, deleteQuestion, deletePlay, deleteQna,
};

/** POST quan-tri — điều phối theo `action` (hành động lạ → 400) */
export async function adminMutate(meta: AdminMeta, body: Record<string, unknown>) {
  const handler = typeof body.action === "string" && Object.hasOwn(ADMIN_ACTIONS, body.action) ? ADMIN_ACTIONS[body.action] : null;
  if (!handler) throw new PublicActionError("Hành động không hợp lệ.");
  return handler(meta, body);
}

// ── Xuất Excel ──

const fmtDateTime = (v: Date | string | null | undefined): string => {
  if (!v) return "";
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("vi-VN", { timeZone: VN_TIMEZONE, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
};
const optionLabel = (options: string[], index: number | null | undefined) =>
  typeof index === "number" && options[index] !== undefined ? `${String.fromCharCode(65 + index)}. ${options[index]}` : "";

interface StoredAnswer {
  questionId?: number;
  choice?: number | null;
  correct?: boolean;
  secLeft?: number;
  gained?: number;
  elapsedMs?: number;
  at?: string;
}

/** Tạo .xlsx 3 sheet (Xếp hạng, Chi tiết đáp án, Hỏi đáp) và ghi audit vì file có SĐT */
export async function adminExportXlsx(meta: AdminMeta, code: string): Promise<{ buffer: Buffer; filename: string }> {
  const ExcelJS = (await import("exceljs")).default;
  const data = await adminGetGame(code);
  const qById = new Map(data.questions.map((q, i) => [q.id, { ...q, no: i + 1 }] as const));

  const wb = new ExcelJS.Workbook();
  wb.creator = "Cổng Thanh niên Trường học";
  const sheet = (name: string, columns: { header: string; key: string; width: number }[]) => {
    const ws = wb.addWorksheet(name);
    ws.columns = columns;
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCE7F5" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    return ws;
  };

  const ranking = sheet("Xếp hạng", [
    { header: "Hạng", key: "rank", width: 7 },
    { header: "Họ tên", key: "name", width: 26 },
    { header: "Trường", key: "school", width: 40 },
    { header: "SĐT", key: "phone", width: 14 },
    { header: "Đúng/Tổng", key: "correct", width: 12 },
    { header: "Thời gian (giây)", key: "time", width: 16 },
    { header: "Điểm", key: "score", width: 9 },
    { header: "Rời màn hình", key: "away", width: 13 },
    { header: "Trạng thái", key: "status", width: 14 },
    { header: "Bắt đầu", key: "start", width: 20 },
    { header: "Kết thúc", key: "end", width: 20 },
  ]);
  for (const p of data.plays) {
    ranking.addRow({
      rank: p.rank ?? "",
      name: p.name,
      school: p.school,
      phone: p.phone,
      correct: `${p.correctCount}/${p.total}`,
      time: Math.round(p.durationMs / 100) / 10,
      score: p.score,
      away: p.awayCount,
      status: p.status === "FINISHED" ? "Hoàn thành" : `Đang chơi (câu ${p.currentIndex + 1})`,
      start: fmtDateTime(p.startedAt),
      end: fmtDateTime(p.finishedAt),
    });
  }
  ranking.getColumn("phone").numFmt = "@";

  const detail = sheet("Chi tiết đáp án", [
    { header: "Họ tên", key: "name", width: 26 },
    { header: "SĐT", key: "phone", width: 14 },
    { header: "Lượt thứ", key: "turn", width: 9 },
    { header: "Câu (theo bộ đề)", key: "no", width: 16 },
    { header: "Nội dung câu hỏi", key: "stem", width: 60 },
    { header: "Đã chọn", key: "chosen", width: 36 },
    { header: "Đáp án đúng", key: "right", width: 36 },
    { header: "Kết quả", key: "result", width: 12 },
    { header: "Giây còn lại", key: "secLeft", width: 13 },
    { header: "Điểm", key: "gained", width: 9 },
    { header: "Thời gian trả lời (giây)", key: "elapsed", width: 22 },
    { header: "Lúc trả lời", key: "at", width: 20 },
  ]);
  for (const p of data.plays) {
    (p.answers as StoredAnswer[]).forEach((a, i) => {
      const q = qById.get(Number(a.questionId));
      detail.addRow({
        name: p.name,
        phone: p.phone,
        turn: i + 1,
        no: q?.no ?? "",
        stem: q?.stem ?? "(câu đã bị xoá)",
        chosen: a.choice === null || a.choice === undefined ? "Hết giờ / không chọn" : optionLabel(q?.options ?? [], a.choice),
        right: q ? optionLabel(q.options, q.correctIndex) : "",
        result: a.correct ? "Đúng" : "Sai",
        secLeft: a.secLeft ?? "",
        gained: a.gained ?? 0,
        elapsed: typeof a.elapsedMs === "number" ? Math.round(a.elapsedMs / 100) / 10 : "",
        at: fmtDateTime(a.at),
      });
    });
  }
  detail.getColumn("phone").numFmt = "@";
  detail.getColumn("stem").alignment = { wrapText: true, vertical: "top" };

  const qna = sheet("Hỏi đáp", [
    { header: "Thời gian", key: "at", width: 20 },
    { header: "Họ tên", key: "name", width: 26 },
    { header: "Trường", key: "school", width: 40 },
    { header: "Nội dung", key: "content", width: 80 },
  ]);
  for (const x of data.qna) qna.addRow({ at: fmtDateTime(x.createdAt), name: x.name, school: x.school, content: x.content });
  qna.getColumn("content").alignment = { wrapText: true, vertical: "top" };

  await withTransaction((client) =>
    audit(client, meta, "MINIGAME_EXPORT", "minigame_games", data.game.id, null, { code, players: data.plays.length }),
  );
  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), filename: `minigame-${data.game.code}.xlsx` };
}
