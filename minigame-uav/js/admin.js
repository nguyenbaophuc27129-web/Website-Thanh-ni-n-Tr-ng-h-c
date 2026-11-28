/* ============================================================
   TRANG QUẢN TRỊ — Workshop UAV 2026 (admin.html)
   Ban Tổ chức: đăng nhập bằng email + mật khẩu (tài khoản trong
   database máy chủ) — tự quản bộ câu hỏi minigame, cổng mở/đóng
   sự kiện, xem toàn bộ dữ liệu + xuất Excel.
   ============================================================ */

'use strict';

const $ = (sel) => document.querySelector(sel);

let demoMode = false;

/* ---------- Kết nối API ---------- */
const TOKEN_KEY = 'uav_admin_token';
const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
const setToken = (t) => { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); };

function apiAuth(path, opts = {}) {
  opts.headers = Object.assign({}, opts.headers, { Authorization: 'Bearer ' + getToken() });
  if (opts.body) opts.headers['Content-Type'] = 'application/json';
  return fetch(CONFIG.API_BASE + '/api' + path, {
    method: opts.method || 'GET',
    headers: opts.headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }).then(async (res) => {
    let data = null;
    try { data = await res.json(); } catch (_) { /* body rỗng */ }
    return { ok: res.ok, status: res.status, data };
  });
}

// Phiên hết hạn: xoá token và về màn đăng nhập
function handleUnauth(r) {
  if (r && r.status === 401) {
    setToken('');
    sessionStorage.removeItem('uav_admin_email');
    location.reload();
    return true;
  }
  return false;
}

/* ---------- Tiện ích ---------- */
function escapeHTML(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

let toastTimer = null;
function showToast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (type ? ' ' + type : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = 'toast'; }, 2800);
}

function fmtDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}p ${s}s` : `${s}s`;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

// ISO -> giá trị cho <input type="datetime-local"> theo giờ máy
function isoToLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function setGateBadge(state) {
  const b = $('#gateStateBadge');
  if (!b) return;
  if (state === 'open') {
    b.textContent = '🟢 ĐANG MỞ';
    b.className = 'gate-badge open';
  } else if (state === 'ended') {
    b.textContent = '🏁 ĐÃ KẾT THÚC';
    b.className = 'gate-badge ended';
  } else {
    b.textContent = '🔒 ĐANG ĐÓNG';
    b.className = 'gate-badge closed';
  }
}

/* ---------- Đăng nhập Ban Tổ chức ---------- */
const gateError = (msg) => {
  const el = $('#gateError');
  el.textContent = msg;
  el.hidden = false;
};

$('#gateForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#gateError').hidden = true;
  const btn = $('#gateForm button[type=submit]');
  btn.disabled = true;
  btn.textContent = 'Đang đăng nhập...';

  const email = $('#gateEmail').value.trim();
  const pass = $('#gatePass').value;

  if (demoMode) {
    // Không gọi được máy chủ: cổng mật khẩu demo đơn giản
    if (pass === String(CONFIG.ADMIN_PASSWORD)) {
      sessionStorage.setItem('uav_admin_ok', '1');
      openAdmin();
      return;
    }
    gateError('⚠️ Mật khẩu demo chưa đúng. Thử lại nhé!');
    btn.disabled = false;
    btn.textContent = 'Đăng nhập';
    return;
  }

  try {
    const r = await apiAuth('/admin/login', { method: 'POST', body: { email, password: pass } });
    if (r.ok && r.data && r.data.token) {
      setToken(r.data.token);
      sessionStorage.setItem('uav_admin_email', r.data.email || email);
      openAdmin();
      return;
    }
    if (r.status === 401) gateError('⚠️ Email hoặc mật khẩu chưa đúng. Thử lại nhé!');
    else if (r.status === 429) gateError('⚠️ Đăng nhập sai quá nhiều lần — đợi 10 phút rồi thử lại.');
    else gateError('⚠️ ' + ((r.data && r.data.error) || 'Không đăng nhập được.'));
  } catch (_) {
    // Mất kết nối giữa chừng -> rơi về demo nếu mật khẩu demo khớp
    if (pass === String(CONFIG.ADMIN_PASSWORD)) {
      demoMode = true;
      sessionStorage.setItem('uav_admin_ok', '1');
      openAdmin();
      return;
    }
    gateError('⚠️ Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  btn.disabled = false;
  btn.textContent = 'Đăng nhập';
});

// Khởi động: kiểm tra máy chủ + khôi phục phiên cũ
(async function initGate() {
  try {
    const r = await fetch(CONFIG.API_BASE + '/api/status');
    if (!r.ok) throw new Error('status ' + r.status);
  } catch (_) {
    demoMode = true;
    $('#gateEmailField').hidden = true;
    $('#gateHint').innerHTML = 'Chưa kết nối được máy chủ — đang chạy <b>chế độ Demo</b>. Mật khẩu demo đặt trong <b>js/config.js</b>.';
    if (sessionStorage.getItem('uav_admin_ok') === '1') openAdmin();
    return;
  }

  if (getToken()) {
    try {
      const r = await apiAuth('/admin/me');
      if (r.ok && r.data && r.data.email) {
        sessionStorage.setItem('uav_admin_email', r.data.email);
        openAdmin();
        return;
      }
      if (r.status === 401) setToken(''); // phiên hết hạn
    } catch (_) { /* về màn đăng nhập */ }
  }
})();

$('#btnLogout').addEventListener('click', () => {
  setToken('');
  sessionStorage.removeItem('uav_admin_ok');
  sessionStorage.removeItem('uav_admin_email');
  location.reload();
});

$('#btnRefresh').addEventListener('click', () => {
  loadAll();
  showToast('Đã làm mới dữ liệu', 'success');
});

function openAdmin() {
  $('#adminGate').hidden = true;
  $('#adminWrap').hidden = false;
  if (demoMode) {
    $('#demoBanner').hidden = false;
    $('#quizQuestionsCard').hidden = true; // quản lý câu hỏi chỉ có ở chế độ máy chủ
    $('#scheduleCard').hidden = true;      // cổng + dọn dữ liệu cũng vậy
  } else {
    const email = sessionStorage.getItem('uav_admin_email');
    if (email) $('#adminWho').textContent = email;
    loadSchedule();
  }
  loadAll();
  loadQuizQuestions();
  startRefresh();
}

/* ---------- Tải dữ liệu ---------- */
let scoresData = [];
let questionsData = [];
let regCountData = 0;

let refreshTimer = null;
let refreshPeriod = (CONFIG.REFRESH_LEADERBOARD_SEC || 20) * 1000;
let liveMode = false;

function startRefresh() {
  clearInterval(refreshTimer);
  refreshTimer = setInterval(loadAll, refreshPeriod);
}

async function loadAll() {
  $('#adminStatus').textContent = 'Đang tải dữ liệu...';
  scoresData = await fetchScores();
  questionsData = await fetchQuestions();
  regCountData = await loadRegCount();
  render();
  $('#adminStatus').textContent =
    (demoMode ? 'Chế độ Demo (máy này) — ' : 'Kết nối SQL máy chủ — ') +
    'cập nhật lúc ' + new Date().toLocaleTimeString('vi-VN');
  if (!$('#liveOverlay').hidden) renderLiveBoard();
}

async function loadRegCount() {
  if (demoMode) {
    try { return parseInt(localStorage.getItem('uav_demo_regs') || '0', 10) || 0; }
    catch (_) { return 0; }
  }
  const r = await apiAuth('/admin/registrations-count');
  if (!r.ok) {
    handleUnauth(r);
    console.error(r.data);
    return regCountData;
  }
  return (r.data && r.data.count) || 0;
}

async function fetchScores() {
  if (demoMode) {
    try { return JSON.parse(localStorage.getItem('uav_demo_scores') || '[]'); }
    catch (_) { return []; }
  }
  const r = await apiAuth('/admin/players');
  if (!r.ok) {
    if (!handleUnauth(r)) { console.error(r.data); showToast('Lỗi tải bảng vàng', 'error'); }
    return [];
  }
  return r.data || [];
}

async function fetchQuestions() {
  if (demoMode) {
    try { return JSON.parse(localStorage.getItem('uav_demo_questions') || '[]'); }
    catch (_) { return []; }
  }
  try {
    const r = await apiAuth('/questions');
    if (!r.ok) { console.error(r.data); showToast('Lỗi tải câu hỏi', 'error'); return []; }
    return r.data || [];
  } catch (e) {
    console.error(e);
    return [];
  }
}

/* ---------- Cổng sự kiện (lịch mở/đóng) ---------- */
async function loadSchedule() {
  if (demoMode) return;
  try {
    const r = await apiAuth('/admin/schedule');
    if (!r.ok) { handleUnauth(r); return; }
    $('#opensAt').value = isoToLocalInput(r.data.opens_at);
    $('#closesAt').value = isoToLocalInput(r.data.closes_at);
    setGateBadge(r.data.state);
  } catch (_) { /* bỏ qua, lần làm mới sau thử lại */ }
}

$('#btnSaveSchedule').addEventListener('click', async () => {
  const err = $('#scheduleError');
  err.hidden = true;
  const opens = $('#opensAt').value;
  const closes = $('#closesAt').value;
  if (!opens || !closes) {
    err.textContent = '⚠️ Cần chọn cả giờ mở và giờ đóng.';
    err.hidden = false;
    return;
  }
  if (new Date(closes) <= new Date(opens)) {
    err.textContent = '⚠️ Giờ đóng cổng phải sau giờ mở.';
    err.hidden = false;
    return;
  }
  const btn = $('#btnSaveSchedule');
  btn.disabled = true;
  btn.textContent = 'Đang lưu...';
  try {
    const r = await apiAuth('/admin/schedule', {
      method: 'PUT',
      body: { opens_at: new Date(opens).toISOString(), closes_at: new Date(closes).toISOString() },
    });
    if (!r.ok) {
      if (!handleUnauth(r)) {
        err.textContent = '⚠️ ' + ((r.data && r.data.error) || 'Không lưu được lịch.');
        err.hidden = false;
      }
    } else {
      setGateBadge(r.data.state);
      showToast('Đã lưu lịch cổng — ' + (r.data.state === 'open' ? 'cổng đang MỞ' : r.data.state === 'ended' ? 'cổng đã kết thúc' : 'cổng đang ĐÓNG'), 'success');
    }
  } catch (_) {
    err.textContent = '⚠️ Không kết nối được máy chủ.';
    err.hidden = false;
  }
  btn.disabled = false;
  btn.textContent = '💾 Lưu lịch cổng';
});

/* ---------- Xoá sạch dữ liệu người chơi & đăng ký ---------- */
$('#btnResetData').addEventListener('click', async () => {
  if (!confirm('XOÁ TOÀN BỘ kết quả thi và lượt đăng ký?\nBảng vàng sẽ về 0 — KHÔNG thể hoàn tác!')) return;
  const typed = prompt('Để xác nhận, hãy gõ chữ XOA vào ô bên dưới rồi bấm OK:');
  if (typed !== 'XOA') {
    showToast('Đã huỷ — không xoá gì cả.');
    return;
  }
  const btn = $('#btnResetData');
  btn.disabled = true;
  btn.textContent = 'Đang xoá...';
  try {
    const r = await apiAuth('/admin/reset', { method: 'POST' });
    if (!r.ok) {
      if (!handleUnauth(r)) showToast('Không xoá được: ' + ((r.data && r.data.error) || 'lỗi máy chủ'), 'error');
    } else {
      showToast('Đã xoá sạch dữ liệu người chơi & đăng ký', 'success');
      loadAll();
    }
  } catch (_) {
    showToast('Không kết nối được máy chủ.', 'error');
  }
  btn.disabled = false;
  btn.textContent = '🗑 Xoá dữ liệu người chơi & đăng ký';
});

/* ---------- LIVE realtime (kiểu Kahoot) ---------- */
function liveRanked() {
  // Mỗi người tính kết quả tốt nhất, đúng tiêu chí Kế hoạch
  const seen = new Map();
  for (const row of scoresData) {
    const key = (row.name || '').trim().toLowerCase() + '|' + (row.school || '').trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()].sort(
    (a, b) => b.correct_count - a.correct_count || a.duration_seconds - b.duration_seconds
  );
}

function renderLiveBoard() {
  $('#liveCount').textContent = regCountData;
  const ranked = liveRanked().slice(0, 10);
  const board = $('#liveBoard');
  if (!ranked.length) {
    board.innerHTML = '<div class="live-empty">Chưa có kết quả nào — các sinh viên đang thi...</div>';
    return;
  }
  board.innerHTML = ranked.map((row, i) => `
    <div class="live-row live-top${i + 1}">
      <span class="live-rank">${i + 1}</span>
      <span class="live-name">${escapeHTML(row.name)}<small>${escapeHTML(row.school)}</small></span>
      <span class="live-score">${row.correct_count}/${row.total_questions}<small>${fmtDuration(row.duration_seconds)}</small></span>
    </div>`).join('');
}

$('#btnLive').addEventListener('click', () => {
  liveMode = !liveMode;
  refreshPeriod = liveMode ? 5000 : (CONFIG.REFRESH_LEADERBOARD_SEC || 20) * 1000;
  const btn = $('#btnLive');
  btn.textContent = liveMode ? '🟢 LIVE 5s — đang bật' : '🔴 Live 5s';
  btn.classList.toggle('is-live', liveMode);
  startRefresh();
  loadAll();
  showToast(liveMode ? 'Đã bật LIVE — tự cập nhật mỗi 5 giây' : 'Đã tắt LIVE', 'success');
});

$('#btnProject').addEventListener('click', () => {
  const el = $('#liveOverlay');
  el.hidden = false;
  renderLiveBoard();
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
});

function exitLive() {
  $('#liveOverlay').hidden = true;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
$('#btnLiveExit').addEventListener('click', exitLive);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#liveOverlay').hidden) exitLive();
});

/* ---------- Bộ câu hỏi minigame (Ban Tổ chức tự quản) ---------- */
let quizQuestionsData = [];

async function loadQuizQuestions() {
  if (demoMode) return;
  const r = await apiAuth('/admin/quiz-questions');
  if (!r.ok) { handleUnauth(r); console.error(r.data); showToast('Lỗi tải bộ câu hỏi', 'error'); return; }
  quizQuestionsData = r.data || [];
  renderQuizQuestions();
}

function renderQuizQuestions() {
  $('#qqCount').textContent = quizQuestionsData.length;
  const list = $('#qqList');
  $('#qqEmpty').hidden = quizQuestionsData.length > 0;
  list.innerHTML = quizQuestionsData.map((row, i) => {
    const answers = [row.a1, row.a2, row.a3, row.a4]
      .map((a, j) => [a, j])
      .filter(([a]) => a != null && String(a).trim() !== '');
    return `
      <div class="qq-item">
        <div class="qq-item-head">
          <b>Câu ${i + 1}.</b> ${escapeHTML(row.q)}
          <button class="btn btn-ghost qq-del" data-id="${row.id}" title="Xóa câu này">🗑 Xóa</button>
        </div>
        <div class="qq-item-answers">
          ${answers.map(([a, j]) => `<span class="${j === row.c ? 'qq-correct' : ''}">${j === row.c ? '✔' : '✧'} ${escapeHTML(a)}</span>`).join('')}
        </div>
      </div>`;
  }).join('');
  list.querySelectorAll('.qq-del').forEach((btn) => {
    btn.addEventListener('click', () => deleteQuizQuestion(Number(btn.dataset.id)));
  });
}

$('#btnToggleQqForm').addEventListener('click', () => {
  const f = $('#qqForm');
  f.hidden = !f.hidden;
  $('#btnToggleQqForm').textContent = f.hidden ? '＋ Thêm câu hỏi' : '× Đóng form';
});

$('#btnQqCancel').addEventListener('click', () => {
  $('#qqForm').hidden = true;
  $('#btnToggleQqForm').textContent = '＋ Thêm câu hỏi';
});

$('#qqForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#qqError');
  err.hidden = true;
  const q = $('#qqQ').value.trim();
  const a1 = $('#qqA1').value.trim();
  const a2 = $('#qqA2').value.trim();
  const a3 = $('#qqA3').value.trim();
  const a4 = $('#qqA4').value.trim();
  const c = Number(document.querySelector('input[name=qqCorrect]:checked').value);
  if (!q || q.length < 5) { err.textContent = 'Câu hỏi còn quá ngắn.'; err.hidden = false; return; }
  if (!a1 || !a2) { err.textContent = 'Cần ít nhất 2 đáp án A và B.'; err.hidden = false; return; }
  const answers = [a1, a2, a3, a4].filter((a) => a !== '');
  if (c >= answers.length) { err.textContent = 'Đáp án đúng đang chỉ vào ô đáp án còn trống.'; err.hidden = false; return; }

  const btn = $('#qqForm button[type=submit]');
  btn.disabled = true;
  btn.textContent = 'Đang lưu...';
  try {
    const r = await apiAuth('/admin/quiz-questions', {
      method: 'POST',
      body: { q, a1, a2, a3: a3 || null, a4: a4 || null, c },
    });
    if (!r.ok) {
      err.textContent = r.status === 401
        ? '⚠️ Phiên đăng nhập hết hạn — đăng nhập lại nhé!'
        : '⚠️ Lưu lỗi: ' + ((r.data && r.data.error) || 'không rõ nguyên nhân');
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = '💾 Lưu câu hỏi';
      return;
    }
  } catch (_) {
    err.textContent = '⚠️ Không kết nối được máy chủ.';
    err.hidden = false;
    btn.disabled = false;
    btn.textContent = '💾 Lưu câu hỏi';
    return;
  }
  $('#qqForm').reset();
  document.querySelector('input[name=qqCorrect][value="0"]').checked = true;
  btn.disabled = false;
  btn.textContent = '💾 Lưu câu hỏi';
  showToast('Đã thêm câu hỏi mới', 'success');
  loadQuizQuestions();
});

async function deleteQuizQuestion(id) {
  if (!confirm('Xóa câu hỏi này khỏi bộ câu hỏi minigame?')) return;
  const r = await apiAuth('/admin/quiz-questions/' + id, { method: 'DELETE' });
  if (!r.ok) {
    handleUnauth(r);
    showToast('Xóa lỗi: ' + ((r.data && r.data.error) || 'không rõ nguyên nhân'), 'error');
    return;
  }
  showToast('Đã xóa câu hỏi', 'success');
  loadQuizQuestions();
}

/* ---------- Hiển thị ---------- */
function render() {
  // Mỗi người tính kết quả tốt nhất (đúng tiêu chí kế hoạch)
  const seen = new Map();
  for (const row of scoresData) {
    const key = (row.name || '').trim().toLowerCase() + '|' + (row.school || '').trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, row);
  }
  const ranked = [...seen.values()].sort(
    (a, b) => b.correct_count - a.correct_count || a.duration_seconds - b.duration_seconds
  );

  // Thống kê
  $('#adminStats').innerHTML = `
    <div class="stat-box"><b>${scoresData.length}</b><small>tổng lượt tham gia minigame</small></div>
    <div class="stat-box violet"><b>${ranked.length}</b><small>người chơi (mỗi người tính điểm cao nhất)</small></div>
    <div class="stat-box amber"><b>${questionsData.length}</b><small>câu hỏi gửi về tọa đàm</small></div>
    ${demoMode ? '' : `<div class="stat-box"><b>${quizQuestionsData.length}</b><small>câu hỏi minigame trong database</small></div>`}
    <div class="stat-box green"><b>${regCountData}</b><small>sinh viên đăng ký tham dự</small></div>`;

  // Bảng vàng
  const body = $('#scoresBody');
  if (!ranked.length) {
    body.innerHTML = '';
    $('#scoresEmpty').hidden = false;
  } else {
    $('#scoresEmpty').hidden = true;
    body.innerHTML = ranked.map((row, i) => `
      <tr class="${i < 3 ? 'top' + (i + 1) : ''}">
        <td>${i + 1}</td>
        <td class="name">${escapeHTML(row.name)}${i < 3 ? [' 🥇', ' 🥈', ' 🥉'][i] : ''}</td>
        <td class="t-muted">${escapeHTML(row.school)}</td>
        <td class="t-muted">${escapeHTML(row.phone || '')}</td>
        <td class="t-center">${row.correct_count}/${row.total_questions}</td>
        <td class="t-muted">${fmtDuration(row.duration_seconds)}</td>
        <td class="t-center t-score">${row.score}</td>
        <td class="t-center ${row.violations ? 't-viol' : 't-muted'}">${row.violations || 0}</td>
        <td class="t-muted">${fmtTime(row.created_at)}</td>
      </tr>`).join('');
  }

  // Câu hỏi tọa đàm
  const list = $('#questionsList');
  if (!questionsData.length) {
    list.innerHTML = '';
    $('#questionsEmpty').hidden = false;
  } else {
    $('#questionsEmpty').hidden = true;
    list.innerHTML = questionsData.map((q) => `
      <div class="ask-item">
        <div class="ask-item-head">
          <span><b>${escapeHTML(q.name)}</b> • ${escapeHTML(q.school)}</span>
          <span>${fmtTime(q.created_at)}</span>
        </div>
        <div class="ask-item-body">${escapeHTML(q.content)}</div>
      </div>`).join('');
  }
}

/* ---------- Xuất CSV (mở bằng Excel) ---------- */
function downloadCSV(filename, headers, rows) {
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('Đã xuất ' + filename, 'success');
}

$('#btnExportScores').addEventListener('click', () => {
  // Tính lại hạng như bảng hiển thị
  const seen = new Map();
  for (const row of scoresData) {
    const key = (row.name || '').trim().toLowerCase() + '|' + (row.school || '').trim().toLowerCase();
    if (!seen.has(key)) seen.set(key, row);
  }
  const ranked = [...seen.values()].sort(
    (a, b) => b.correct_count - a.correct_count || a.duration_seconds - b.duration_seconds
  );
  if (!ranked.length) return showToast('Chưa có dữ liệu để xuất', 'error');
  downloadCSV(
    'bang-vang-uav-2026.csv',
    ['Hạng', 'Họ tên', 'Trường', 'SĐT', 'Câu đúng', 'Tổng câu', 'Thời gian (giây)', 'Điểm', 'Vi phạm', 'Thời điểm'],
    ranked.map((r, i) => [i + 1, r.name, r.school, r.phone || '', r.correct_count, r.total_questions, r.duration_seconds, r.score, r.violations || 0, fmtTime(r.created_at)])
  );
});

$('#btnExportQuestions').addEventListener('click', () => {
  if (!questionsData.length) return showToast('Chưa có dữ liệu để xuất', 'error');
  downloadCSV(
    'cau-hoi-toa-dam-uav-2026.csv',
    ['STT', 'Họ tên', 'Trường', 'Câu hỏi', 'Thời điểm gửi'],
    questionsData.map((q, i) => [i + 1, q.name, q.school, q.content, fmtTime(q.created_at)])
  );
});

// Log chi tiết từng lần chọn đáp án (cột answer_log)
$('#btnExportAnswers').addEventListener('click', () => {
  const rows = [];
  for (const r of scoresData) {
    const log = Array.isArray(r.answer_log) ? r.answer_log : [];
    for (const t of log) {
      rows.push([
        r.name, r.school,
        t.q, t.question || '',
        t.answer == null ? '(hết giờ - không chọn)' : t.answer,
        t.correct ? 'Đúng' : 'Sai',
        t.sec_left != null ? t.sec_left : '',
        t.at || '',
      ]);
    }
  }
  if (!rows.length) return showToast('Chưa có log đáp án nào (log xuất hiện khi thí sinh thi từ bản mới)', 'error');
  downloadCSV(
    'log-dap-an-uav-2026.csv',
    ['Họ tên', 'Trường', 'Câu số', 'Câu hỏi', 'Đáp án chọn', 'Kết quả', 'Giây còn lại', 'Thời điểm chọn'],
    rows
  );
});
