'use strict';

/* ============================================================
   API MINIGAME — WORKSHOP UAV 2026
   Node http thuần + pg (duy nhất dependency). Nghe cổng nội bộ
   8787, chỉ Caddy gọi tới (uav.<DOMAIN>/api/*) nên không cần CORS.
   Môi trường: DATABASE_URL, TOKEN_SECRET, PORT (mặc định 8787).
   ============================================================ */

const http = require('http');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = Number(process.env.PORT || 8787);
const TOKEN_SECRET = process.env.TOKEN_SECRET || '';
if (!TOKEN_SECRET) {
  console.error('Thiếu TOKEN_SECRET — từ chối chạy (xem secrets/minigame.env)');
  process.exit(1);
}
const TOKEN_TTL_MS = 24 * 3600 * 1000; // phiên quản trị 24 giờ

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

/* ---------- Token quản trị: HMAC stateless ---------- */
function signToken(email) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + TOKEN_TTL_MS }))
    .toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const dot = token.indexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const sig = Buffer.from(token.slice(dot + 1));
  const expect = Buffer.from(
    crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url')
  );
  if (sig.length !== expect.length || !crypto.timingSafeEqual(sig, expect)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.email !== 'string' || typeof data.exp !== 'number') return null;
    if (data.exp < Date.now()) return null;
    return { email: data.email };
  } catch (_) {
    return null;
  }
}

function tokenFrom(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  return m ? verifyToken(m[1]) : null;
}

/* ---------- Chặn dò mật khẩu: 5 sai / 10 phút / IP ---------- */
const loginFails = new Map(); // ip -> { count, firstAt }
const LOGIN_MAX_FAILS = 5;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;

function loginBlocked(ip) {
  const rec = loginFails.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.firstAt > LOGIN_WINDOW_MS) {
    loginFails.delete(ip);
    return false;
  }
  return rec.count >= LOGIN_MAX_FAILS;
}

function loginFail(ip) {
  const rec = loginFails.get(ip);
  if (!rec || Date.now() - rec.firstAt > LOGIN_WINDOW_MS) {
    loginFails.set(ip, { count: 1, firstAt: Date.now() });
  } else {
    rec.count++;
  }
}

/* ---------- Xác thực mật khẩu scrypt (schema.sql seed) ---------- */
function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 4 || parts[0] !== 'scrypt') return false;
    const N = parseInt(parts[1], 10);
    const salt = Buffer.from(parts[2], 'hex');
    const expect = Buffer.from(parts[3], 'hex');
    const got = crypto.scryptSync(String(password), salt, expect.length, { N, r: 8, p: 1 });
    return crypto.timingSafeEqual(got, expect);
  } catch (_) {
    return false;
  }
}

/* ---------- Cổng mở/đóng theo lịch (bảng settings, id=1) ---------- */
async function getSchedule() {
  const { rows } = await pool.query('select opens_at, closes_at from settings where id = 1');
  return rows.length ? rows[0] : null;
}

function gateState(sched) {
  if (!sched || !sched.opens_at || !sched.closes_at) {
    return { state: 'closed', opens_at: null, closes_at: null };
  }
  const now = Date.now();
  const opens = sched.opens_at.getTime();
  const closes = sched.closes_at.getTime();
  const state = now < opens ? 'closed' : now > closes ? 'ended' : 'open';
  return {
    state,
    opens_at: sched.opens_at.toISOString(),
    closes_at: sched.closes_at.toISOString(),
  };
}

/* ---------- Kiểm tra dữ liệu (thay RLS validate cũ) ---------- */
const str = (v) => (typeof v === 'string' ? v.trim() : '');

function validPerson(name, school, phone) {
  if (typeof name !== 'string' || typeof school !== 'string') return null;
  name = name.trim();
  school = school.trim();
  if (name.length < 2 || name.length > 120) return null;
  if (school.length < 2 || school.length > 200) return null;
  const digits = str(phone).replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return null;
  return { name, school, phone: digits };
}

function validResult(b) {
  const person = validPerson(b.name, b.school, b.phone);
  if (!person) return null;
  const total = Number(b.total_questions);
  const correct = Number(b.correct_count);
  const dur = Number(b.duration_seconds);
  const score = Number(b.score);
  const viol = b.violations == null ? 0 : Number(b.violations);
  if (!Number.isInteger(total) || total < 1 || total > 1000) return null;
  if (!Number.isInteger(correct) || correct < 0 || correct > total) return null;
  if (!Number.isInteger(dur) || dur < 0 || dur > 86400) return null;
  if (!Number.isInteger(score) || score < 0 || score > 10000000) return null;
  if (!Number.isInteger(viol) || viol < 0 || viol > 1000) return null;
  let log = null;
  if (b.answer_log != null) {
    if (!Array.isArray(b.answer_log) || b.answer_log.length > 1000) return null;
    log = b.answer_log;
  }
  return { ...person, total, correct, dur, score, viol, log };
}

function validQuestion(b) {
  const name = str(b.name);
  const school = str(b.school);
  const content = str(b.content);
  if (name.length < 2 || name.length > 120) return null;
  if (school.length < 2 || school.length > 200) return null;
  if (content.length < 5 || content.length > 2000) return null;
  return { name, school, content };
}

function validQuizQuestion(b) {
  const q = str(b.q);
  const a1 = str(b.a1);
  const a2 = str(b.a2);
  const a3 = str(b.a3) || null;
  const a4 = str(b.a4) || null;
  const c = Number(b.c);
  if (q.length < 5 || q.length > 500) return null;
  if (!a1 || a1.length > 200 || !a2 || a2.length > 200) return null;
  if (a3 && a3.length > 200) return null;
  if (a4 && a4.length > 200) return null;
  if (!Number.isInteger(c) || c < 0 || c > 3) return null;
  const answers = [a1, a2, a3, a4].filter((a) => a != null);
  if (c >= answers.length) return null;
  return { q, a1, a2, a3, a4, c };
}

/* ---------- HTTP helpers ---------- */
function sendJSON(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error('Body quá lớn'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJSON(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch (_) {
    return null;
  }
}

function isUniqueViolation(err) {
  return err && err.code === '23505';
}

/* ---------- Router ---------- */
const routes = [];
function route(method, pattern, handler, needsAuth = false) {
  routes.push({ method, pattern, handler, needsAuth });
}

/* ============ CÔNG KHAI ============ */

// Trạng thái cổng sự kiện cho overlay đếm ngược
route('GET', /^\/api\/status$/, async (req, res) => {
  sendJSON(res, 200, gateState(await getSchedule()));
});

// Bộ câu hỏi minigame do Ban Tổ chức nhập ở admin (rỗng → web dùng câu mẫu tĩnh)
route('GET', /^\/api\/quiz-questions$/, async (req, res) => {
  const { rows } = await pool.query(
    'select id, q, a1, a2, a3, a4, c from quiz_questions order by created_at asc'
  );
  sendJSON(res, 200, rows);
});

// Đăng ký tham dự (bộ đếm live kiểu Kahoot) — trùng SĐT → 409
route('POST', /^\/api\/register$/, async (req, res) => {
  const g = gateState(await getSchedule());
  if (g.state !== 'open') return sendJSON(res, 403, { error: 'gate_' + g.state });

  const body = await readJSON(req);
  const p = body && validPerson(body.name, body.school, body.phone);
  if (!p) return sendJSON(res, 400, { error: 'Dữ liệu chưa hợp lệ.' });

  try {
    await pool.query(
      'insert into registrations (name, school, phone) values ($1, $2, $3)',
      [p.name, p.school, p.phone]
    );
    sendJSON(res, 200, { ok: true });
  } catch (err) {
    if (isUniqueViolation(err)) return sendJSON(res, 409, { error: 'duplicate' });
    throw err;
  }
});

// Lưu kết quả thi — trùng SĐT → 409, cổng đóng → 403
route('POST', /^\/api\/results$/, async (req, res) => {
  const g = gateState(await getSchedule());
  if (g.state !== 'open') return sendJSON(res, 403, { error: 'gate_' + g.state });

  const body = await readJSON(req);
  const r = body && validResult(body);
  if (!r) return sendJSON(res, 400, { error: 'Dữ liệu chưa hợp lệ.' });

  try {
    await pool.query(
      `insert into players
         (name, school, phone, correct_count, total_questions,
          duration_seconds, score, violations, answer_log)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      // answer_log: JSON.stringify bắt buộc — node-pg biến mảng JS thành array
      // literal Postgres {..} chứ không phải JSON nếu truyền mảng trực tiếp
      [r.name, r.school, r.phone, r.correct, r.total, r.dur, r.score, r.viol,
       r.log ? JSON.stringify(r.log) : null]
    );
    sendJSON(res, 200, { ok: true });
  } catch (err) {
    if (isUniqueViolation(err)) return sendJSON(res, 409, { error: 'duplicate' });
    throw err;
  }
});

// Bảng vàng công khai: KHÔNG trả SĐT/vi phạm/log
route('GET', /^\/api\/leaderboard$/, async (req, res, params) => {
  const limit = Math.min(
    Math.max(parseInt(params.query.get('limit') || '300', 10) || 300, 1),
    2000
  );
  const { rows } = await pool.query(
    `select name, school, correct_count, total_questions,
            duration_seconds, score, created_at
     from players
     order by correct_count desc, duration_seconds asc, created_at asc
     limit $1`,
    [limit]
  );
  sendJSON(res, 200, rows);
});

// Câu hỏi tọa đàm: gửi + danh sách (parity quyền anon cũ)
route('GET', /^\/api\/questions$/, async (req, res) => {
  const { rows } = await pool.query(
    'select id, name, school, content, created_at from questions order by created_at desc limit 2000'
  );
  sendJSON(res, 200, rows);
});

route('POST', /^\/api\/questions$/, async (req, res) => {
  const body = await readJSON(req);
  const q = body && validQuestion(body);
  if (!q) return sendJSON(res, 400, { error: 'Dữ liệu chưa hợp lệ.' });
  await pool.query(
    'insert into questions (name, school, content) values ($1, $2, $3)',
    [q.name, q.school, q.content]
  );
  sendJSON(res, 200, { ok: true });
});

/* ============ QUẢN TRỊ (Bearer token) ============ */

route('POST', /^\/api\/admin\/login$/, async (req, res, params) => {
  const ip = params.ip;
  if (loginBlocked(ip)) {
    return sendJSON(res, 429, { error: 'Sai quá nhiều lần — thử lại sau 10 phút.' });
  }
  const body = await readJSON(req);
  const email = str(body && body.email).toLowerCase();
  const password = typeof (body && body.password) === 'string' ? body.password : '';
  if (!email || !password) return sendJSON(res, 400, { error: 'Thiếu email hoặc mật khẩu.' });

  const { rows } = await pool.query(
    'select email, password_hash from admin_users where email = $1',
    [email]
  );
  if (!rows.length || !verifyPassword(password, rows[0].password_hash)) {
    loginFail(ip);
    return sendJSON(res, 401, { error: 'Email hoặc mật khẩu chưa đúng.' });
  }
  loginFails.delete(ip);
  sendJSON(res, 200, { token: signToken(rows[0].email), email: rows[0].email });
}, false);

route('GET', /^\/api\/admin\/me$/, async (req, res, params) => {
  sendJSON(res, 200, { email: params.auth.email });
}, true);

// Chi tiết mọi kết quả: kèm SĐT trao giải, vi phạm, log đáp án
route('GET', /^\/api\/admin\/players$/, async (req, res) => {
  const { rows } = await pool.query(
    `select id, name, school, phone, correct_count, total_questions,
            duration_seconds, score, violations, answer_log, created_at
     from players
     order by correct_count desc, duration_seconds asc, created_at asc
     limit 2000`
  );
  sendJSON(res, 200, rows);
}, true);

route('GET', /^\/api\/admin\/registrations-count$/, async (req, res) => {
  const { rows } = await pool.query('select count(*)::int as count from registrations');
  sendJSON(res, 200, { count: rows[0].count });
}, true);

// Bộ câu hỏi minigame: đọc / thêm / xoá
route('GET', /^\/api\/admin\/quiz-questions$/, async (req, res) => {
  const { rows } = await pool.query(
    'select id, q, a1, a2, a3, a4, c from quiz_questions order by created_at asc'
  );
  sendJSON(res, 200, rows);
}, true);

route('POST', /^\/api\/admin\/quiz-questions$/, async (req, res) => {
  const body = await readJSON(req);
  const q = body && validQuizQuestion(body);
  if (!q) return sendJSON(res, 400, { error: 'Dữ liệu câu hỏi chưa hợp lệ.' });
  const { rows } = await pool.query(
    'insert into quiz_questions (q, a1, a2, a3, a4, c) values ($1, $2, $3, $4, $5, $6) returning id',
    [q.q, q.a1, q.a2, q.a3, q.a4, q.c]
  );
  sendJSON(res, 200, { id: rows[0].id });
}, true);

route('DELETE', /^\/api\/admin\/quiz-questions\/(\d+)$/, async (req, res, params) => {
  const { rowCount } = await pool.query('delete from quiz_questions where id = $1', [
    Number(params.match[1]),
  ]);
  if (!rowCount) return sendJSON(res, 404, { error: 'Không tìm thấy câu hỏi.' });
  sendJSON(res, 200, { ok: true });
}, true);

// Lịch cổng mở/đóng — chị Na tự chỉnh trong admin.html
route('GET', /^\/api\/admin\/schedule$/, async (req, res) => {
  sendJSON(res, 200, gateState(await getSchedule()));
}, true);

route('PUT', /^\/api\/admin\/schedule$/, async (req, res) => {
  const body = await readJSON(req);
  const opens = new Date(str(body && body.opens_at));
  const closes = new Date(str(body && body.closes_at));
  if (isNaN(opens.getTime()) || isNaN(closes.getTime())) {
    return sendJSON(res, 400, { error: 'Thời gian không hợp lệ.' });
  }
  if (closes <= opens) {
    return sendJSON(res, 400, { error: 'Giờ đóng cổng phải sau giờ mở.' });
  }
  await pool.query(
    `insert into settings (id, opens_at, closes_at, updated_at)
     values (1, $1, $2, now())
     on conflict (id) do update
       set opens_at = excluded.opens_at,
           closes_at = excluded.closes_at,
           updated_at = now()`,
    [opens, closes]
  );
  sendJSON(res, 200, gateState({ opens_at: opens, closes_at: closes }));
}, true);

// Xoá sạch dữ liệu người chơi + đăng ký (dọn test, làm lại sau sự kiện)
route('POST', /^\/api\/admin\/reset$/, async (req, res) => {
  await pool.query('delete from players');
  await pool.query('delete from registrations');
  sendJSON(res, 200, { ok: true });
}, true);

/* ---------- Server ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;

  for (const r of routes) {
    if (r.method !== req.method) continue;
    const match = r.pattern.exec(path);
    if (!match) continue;

    const auth = r.needsAuth ? tokenFrom(req) : null;
    if (r.needsAuth && !auth) {
      return sendJSON(res, 401, { error: 'Phiên đăng nhập hết hạn — đăng nhập lại.' });
    }

    try {
      return await r.handler(req, res, { match, query: url.searchParams, auth, ip: req.socket.remoteAddress || '' });
    } catch (err) {
      console.error(new Date().toISOString(), req.method, path, err.message || err);
      if (!res.headersSent) {
        sendJSON(res, err.statusCode || 500, { error: 'Lỗi máy chủ.' });
      }
      return;
    }
  }

  sendJSON(res, 404, { error: 'Không tìm thấy endpoint.' });
});

server.listen(PORT, () => {
  console.log(`API minigame UAV đang nghe cổng ${PORT}`);
});

// Thoát sạch khi compose dừng container
process.on('SIGTERM', () => {
  server.close(() => pool.end());
});
