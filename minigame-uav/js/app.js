/* ============================================================
   WORKSHOP UAV 2026 — LOGIC WEBSITE MINIGAME
   Máy chủ TNTH phát từng câu, chấm điểm và xếp hạng (xem js/api.js).
   ============================================================ */

'use strict';

/* ---------- Tiện ích ---------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

// Tạo phần tử với nội dung dạng văn bản (textContent — không bao giờ là HTML)
function h(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let toastTimer = null;
function showToast(message, type = '') {
  const toast = $('#toast');
  toast.textContent = message;
  toast.className = 'toast show' + (type ? ' ' + type : '');
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.className = 'toast';
    setTimeout(() => { toast.hidden = true; }, 300);
  }, 3200);
}

function showError(el, msg) {
  el.textContent = '⚠️ ' + msg;
  el.hidden = false;
}

// Khoá nút + đổi chữ trong lúc chờ máy chủ (chống bấm đúp)
async function busy(btn, label, task) {
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = label;
  try {
    return await task();
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

// Thời gian dạng mm:ss từ mili giây
function fmtDuration(ms) {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

/* ---------- Điền thông tin sự kiện vào trang ---------- */
function fillEventInfo() {
  $$('[data-event]').forEach((el) => {
    const key = el.getAttribute('data-event');
    if (CONFIG.EVENT[key]) el.textContent = CONFIG.EVENT[key];
  });
  $('#lbRefreshInfo').textContent = CONFIG.REFRESH_LEADERBOARD_SEC;
}

/* ---------- Thông tin game từ máy chủ (luật chơi + bảng vàng) ---------- */
let game = null; // { title, status, secondsPerQuestion, pointsPerCorrect, speedBonusMax, questionCount }

// Thông báo ở màn luật chơi; blocked = không cho bắt đầu
function setGameNote(message, blocked) {
  const note = $('#gameNote');
  note.hidden = !message;
  note.textContent = message ? '⛔ ' + message : '';
  $('#btnStartQuiz').disabled = blocked;
}

async function refreshGame() {
  gateFetchedAt = Date.now();
  askFetchedAt = gateFetchedAt;
  const data = await Api.getGame();
  game = data.game; // status = trạng thái hiệu lực: UPCOMING | OPEN | CLOSED (máy chủ đã xét lịch)
  $$('[data-game]').forEach((el) => {
    el.textContent = game[el.getAttribute('data-game')];
  });
  const closed = game.status === 'CLOSED';
  const upcoming = game.status === 'UPCOMING';
  setGameNote(
    closed ? 'Minigame đã kết thúc. Bạn vẫn có thể xem bảng vàng.' : upcoming ? 'Minigame chưa đến giờ mở.' : '',
    closed || upcoming,
  );
  clockOffsetMs = Date.parse(data.serverNow) - Date.now() || 0;
  renderGate();
  renderAskGate();
  return data;
}

/* ---------- Cổng mở/đóng theo lịch (dựa trên phản hồi getGame, không gọi thêm API) ---------- */
const GATE_RETRY_MS = 3000; // đếm ngược về 0 mà máy chủ chưa mở: tối thiểu 3s mới hỏi lại
let clockOffsetMs = 0;      // serverNow - Date.now(): đếm ngược theo đồng hồ máy chủ, không tin đồng hồ máy người chơi
let gateTimer = null;       // nhịp 1s đếm ngược
let gateFetchedAt = 0;      // lần gọi getGame gần nhất
let gateDismissed = false;  // đã bấm "Xem bảng vàng" ở màn kết thúc

// "HH:mm ngày dd/MM/yyyy" theo giờ Việt Nam
function fmtOpenTime(iso) {
  const parts = new Intl.DateTimeFormat('vi-VN', {
    timeZone: CONFIG.TIMEZONE, hour: '2-digit', minute: '2-digit',
    day: '2-digit', month: '2-digit', year: 'numeric', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type) => (parts.find((p) => p.type === type) || {}).value || '';
  return `${get('hour')}:${get('minute')} ngày ${get('day')}/${get('month')}/${get('year')}`;
}

function renderGate() {
  const ov = $('#gateOverlay');
  const status = game && game.status;
  const onBoard = location.hash === '#leaderboard';
  if (status !== 'CLOSED') gateDismissed = false;
  else if (onBoard) gateDismissed = true; // đang xem bảng vàng thì không che
  // Đang chơi dở (có lượt trong sessionStorage) thì không che màn chơi — cho chơi nốt
  const playing = quizActive || !!loadSession();
  const show = !playing && (status === 'UPCOMING' || (status === 'CLOSED' && !gateDismissed));

  clearInterval(gateTimer);
  gateTimer = null;
  if (!show) {
    ov.hidden = true;
    return;
  }

  const ended = status === 'CLOSED';
  $('#gateIcon').textContent = ended ? '🏁' : '🔒';
  $('#gateTitle').textContent = ended ? 'Sự kiện đã kết thúc' : 'Sự kiện chưa mở';
  $('#gateMsg').textContent = ended
    ? `Cảm ơn bạn đã quan tâm đến ${CONFIG.EVENT.SHORT_NAME}. Bạn vẫn có thể xem bảng vàng.`
    : (game.opensAt
      ? `Minigame sẽ mở lúc ${fmtOpenTime(game.opensAt)}. Bạn quay lại sau nhé!`
      : 'Minigame sẽ mở đúng giờ diễn ra chương trình. Bạn quay lại sau nhé!');
  $('#gateBtn').hidden = !ended;

  const countdown = $('#gateCountdown');
  countdown.hidden = ended || !game.opensAt;
  if (!countdown.hidden) {
    tickGateCountdown();
    gateTimer = setInterval(tickGateCountdown, 1000);
  }
  ov.hidden = false;
}

function tickGateCountdown() {
  const diff = Date.parse(game.opensAt) - (Date.now() + clockOffsetMs);
  const el = $('#gateCountdown');
  if (diff <= 0) {
    el.textContent = 'Đang mở...';
    // Tới giờ mở -> hỏi lại để gỡ overlay (có giãn cách, tránh dội máy chủ nếu chưa mở)
    if (Date.now() - gateFetchedAt >= GATE_RETRY_MS) refreshGame().catch(() => {});
    return;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const d = Math.floor(diff / 86400000);
  const hh = Math.floor(diff / 3600000) % 24;
  const mm = Math.floor(diff / 60000) % 60;
  const ss = Math.floor(diff / 1000) % 60;
  el.textContent = (d > 0 ? d + ' ngày ' : '') + [hh, mm, ss].map(pad).join(':');
}

// Overlay đang hiện: kiểm tra lại định kỳ (Ban Tổ chức mở/đóng thủ công thì tự gỡ)
setInterval(() => {
  if (!$('#gateOverlay').hidden) refreshGame().catch(() => {});
}, CONFIG.GATE_RECHECK_SEC * 1000);

// Sự kiện đã kết thúc: đóng overlay, chuyển sang bảng vàng
$('#gateBtn').addEventListener('click', () => {
  gateDismissed = true;
  $('#gateOverlay').hidden = true;
  if (location.hash === '#leaderboard') navigate();
  else location.hash = '#leaderboard';
});

const ensureGame = async () => game || (await refreshGame()).game;

/* ---------- Cửa nhận câu hỏi tọa đàm (lịch riêng do Ban Tổ chức đặt trên máy chủ) ---------- */
const QNA_RETRY_MS = 3000;
let askTimer = null;      // nhịp 1s đếm ngược cửa nhận câu hỏi
let askFetchedAt = 0;     // lần gọi getGame gần nhất (giãn cách khi hỏi lại)

// Hiện form hỏi đáp khi cửa mở; còn lại hiện thông báo + đếm ngược tới lúc mở
function renderAskGate() {
  const gate = $('#askGate');
  if (!game) { gate.hidden = true; return; }
  const state = game.qnaStatus || 'OPEN'; // UPCOMING | OPEN | ENDED (máy chủ tính theo lịch)
  const open = state === 'OPEN';
  gate.hidden = open;
  $('#askForm').hidden = !open;
  if (!open) $('#askSuccess').hidden = true;
  clearInterval(askTimer);
  askTimer = null;
  const countdown = $('#askCountdown');
  if (open) {
    $('#askWindowInfo').hidden = !(game.qnaClosesAt);
    $('#askWindowInfo').textContent = game.qnaClosesAt
      ? `⏳ Cửa nhận câu hỏi đóng lúc ${fmtOpenTime(game.qnaClosesAt)} — hãy gửi sớm nhé!`
      : '';
    return;
  }
  $('#askWindowInfo').hidden = true;
  if (state === 'UPCOMING') {
    $('#askGateTitle').textContent = 'Chưa mở nhận câu hỏi';
    $('#askGateMsg').textContent = game.qnaOpensAt
      ? `Cửa nhận câu hỏi cho phần tọa đàm sẽ mở lúc ${fmtOpenTime(game.qnaOpensAt)}. Bạn quay lại sau nhé!`
      : 'Cửa nhận câu hỏi chưa mở. Bạn quay lại sau nhé!';
    countdown.hidden = !game.qnaOpensAt;
    if (!countdown.hidden) {
      tickAskCountdown();
      askTimer = setInterval(tickAskCountdown, 1000);
    }
  } else {
    $('#askGateTitle').textContent = 'Đã hết thời gian nhận câu hỏi';
    $('#askGateMsg').textContent = `Cửa nhận câu hỏi đã đóng${game.qnaClosesAt ? ` lúc ${fmtOpenTime(game.qnaClosesAt)}` : ''}. Cảm ơn bạn đã quan tâm đến chương trình!`;
    countdown.hidden = true;
  }
}

function tickAskCountdown() {
  const diff = Date.parse(game.qnaOpensAt) - (Date.now() + clockOffsetMs);
  const el = $('#askCountdown');
  if (diff <= 0) {
    el.textContent = 'Đang mở...';
    // Tới giờ mở -> hỏi lại để hiện form (có giãn cách, tránh dội máy chủ)
    if (Date.now() - askFetchedAt >= QNA_RETRY_MS) {
      askFetchedAt = Date.now();
      refreshGame().catch(() => {});
    }
    return;
  }
  const pad = (n) => String(n).padStart(2, '0');
  const d = Math.floor(diff / 86400000);
  const hh = Math.floor(diff / 3600000) % 24;
  const mm = Math.floor(diff / 60000) % 60;
  const ss = Math.floor(diff / 1000) % 60;
  el.textContent = (d > 0 ? d + ' ngày ' : '') + [hh, mm, ss].map(pad).join(':');
}

/* ---------- Điều hướng giữa các trang (hash router) ---------- */
const VIEWS = ['home', 'minigame', 'leaderboard', 'ask'];

function navigate() {
  const hash = (location.hash || '#home').replace('#', '');
  const view = VIEWS.includes(hash) ? hash : 'home';

  VIEWS.forEach((v) => {
    const el = $('#view-' + v);
    if (el) el.hidden = v !== view;
  });

  $$('.nav-links a').forEach((a) => {
    a.classList.toggle('active', a.getAttribute('href') === '#' + view);
  });

  // Đóng menu mobile + cuộn lên đầu
  $('#navToggle').classList.remove('open');
  $('#navLinks').classList.remove('open');
  window.scrollTo(0, 0);

  if (game) renderGate(); // cổng phụ thuộc trang đang xem (bảng vàng thì không che)
  if (view === 'leaderboard') loadLeaderboard();
  if (view === 'ask') renderAskGate();
}

$('#navToggle').addEventListener('click', () => {
  $('#navToggle').classList.toggle('open');
  $('#navLinks').classList.toggle('open');
});

window.addEventListener('hashchange', navigate);

/* ---------- Hiệu ứng reveal khi cuộn ---------- */
const revealObserver = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (e.isIntersecting) {
      e.target.classList.add('visible');
      revealObserver.unobserve(e.target);
    }
  });
}, { threshold: 0.12 });

function watchReveals() {
  $$('.reveal').forEach((el) => revealObserver.observe(el));
}

/* ============================================================
   MINIGAME
   ============================================================ */
const quiz = {
  session: null,     // { playId, token, name } — cũng lưu sessionStorage để tải lại trang
  total: 0,          // tổng số câu
  secondsPerQuestion: 0,
  question: null,    // câu hiện tại { id, index, stem, options, secondsLeft }
  order: [],         // order[vị trí hiển thị] = chỉ số GỐC của đáp án
  timerId: null,
  timeLeft: 0,
  locked: false,     // đang gửi đáp án / đã chọn
  violations: 0,     // số lần rời khỏi màn hình khi đang thi
};

/* ----- Lưu lượt chơi đang dở (sessionStorage, khoá theo mã game) ----- */
const SESSION_KEY = 'minigame:' + CONFIG.GAME_CODE;

function saveSession() {
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(quiz.session)); } catch (_) { /* bỏ qua */ }
}

function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY); } catch (_) { /* bỏ qua */ }
}

function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch (_) { return null; }
}

/* ----- Luật chơi -> Đăng ký ----- */
$('#btnStartQuiz').addEventListener('click', () => showQuizScreen('quizRegister'));

$('#btnRegisterBack').addEventListener('click', () => showQuizScreen('quizIntro'));

function showQuizScreen(id) {
  ['quizIntro', 'quizRegister', 'quizPlay', 'quizResult'].forEach((s) => {
    $('#' + s).hidden = s !== id;
  });
  window.scrollTo({ top: 0 });
}

/* ----- Đăng ký -> máy chủ tạo lượt chơi ----- */
$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#regName').value.trim();
  const school = $('#regSchool').value.trim();
  const phone = $('#regPhone').value.trim();
  const err = $('#registerError');

  if (name.length < 2) return showError(err, 'Vui lòng nhập họ tên đầy đủ.');
  if (school.length < 2) return showError(err, 'Vui lòng nhập tên trường.');
  const digits = phone.replace(/[^0-9]/g, '');
  if (digits.length < 9 || digits.length > 15) {
    return showError(err, 'Vui lòng nhập số điện thoại hợp lệ (9–15 số) — mỗi người chỉ được thi 1 lần.');
  }

  err.hidden = true;
  try {
    const res = await busy($('#registerForm button[type="submit"]'), 'Đang vào thi...', async () => {
      await ensureGame();
      return Api.startPlay({ name, school, phone });
    });
    quiz.session = { playId: res.playId, token: res.token, name };
    saveSession();
    quiz.violations = 0;
    beginPlay(res);
  } catch (error) {
    showError(err, error.message);
  }
});

/* ----- Vào màn chơi từ phản hồi bat-dau (tạo mới hoặc tiếp tục) ----- */
function beginPlay(res) {
  if (res.finished) return showResult(res.result);

  quiz.total = res.total;
  quiz.secondsPerQuestion = res.secondsPerQuestion;
  updateViolationBadge();

  $('#quizPlayerName').textContent = '👤 ' + quiz.session.name;
  buildRunner();
  showQuizScreen('quizPlay');
  renderQuestion(res.question);
  quizActive = true;
}

// Kết thúc lượt: dừng đồng hồ, tắt đếm rời màn hình, xoá lượt đã lưu
function endPlay() {
  stopTimer();
  quizActive = false;
  clearSession();
}

// Tải lại trang: có lượt đang dở thì hỏi máy chủ để chơi tiếp / xem kết quả
async function resumeSavedPlay() {
  const saved = loadSession() || quiz.session;
  if (!saved) return;
  quiz.session = saved;
  try {
    await ensureGame();
    beginPlay(await Api.resumePlay(saved));
    location.hash = '#minigame';
  } catch (error) {
    if (error.status === 403 || error.status === 404) {
      clearSession();
      renderGate(); // hết lượt dở -> áp lại cổng (nếu đang chưa mở / đã kết thúc)
    } else showToast(error.message, 'error');
  }
}

/* ----- Chống rời màn hình khi đang thi -----
   Chuyển tab / thu nhỏ cửa sổ / bấm sang ứng dụng khác đều bị đếm 1 lần vi phạm
   (mỗi đợt rời màn hình chỉ đếm 1 lần nhờ cờ awayCounted). Khi quay lại,
   hiện cảnh báo đỏ. Số lần vi phạm được gửi kèm mỗi câu trả lời. */
let quizActive = false;
let awayCounted = false;
let awayWarnTimer = null;

function countAway() {
  if (!quizActive || awayCounted) return;
  awayCounted = true;
  quiz.violations++;
  updateViolationBadge();
}

function resumeAfterAway() {
  if (!awayCounted) return;
  awayCounted = false;
  showAwayWarning();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) countAway();
  else resumeAfterAway();
});
window.addEventListener('blur', countAway);
window.addEventListener('focus', resumeAfterAway);

function showAwayWarning() {
  const el = $('#awayWarn');
  if (!el) return;
  $('#awayWarnCount').textContent = quiz.violations;
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth; // chạy lại animation
  el.classList.add('show');
  clearTimeout(awayWarnTimer);
  awayWarnTimer = setTimeout(() => {
    el.classList.remove('show');
    el.hidden = true;
  }, 3600);
}

function updateViolationBadge() {
  const el = $('#quizViolations');
  if (!el) return;
  el.hidden = !quiz.violations;
  $('#quizViolationsCount').textContent = quiz.violations;
}

/* ============================================================
   ĐƯỜNG ĐUA 3D — camera sau lưng drone kiểu Subway Surfers
   ============================================================ */
const OBSTACLE_ICONS = ['☁️', '🎈', '🌩️', '🪁', '⛰️', '🌉', '🛰️'];
const AMBIENT_LANES = [22, 78];  // 2 làn biên cho vật cản nền trôi qua
const AMBIENT_ICONS = ['☁️', '🎈', '⛰️', '🛰️'];

function buildRunner() {
  $('#runnerObstacles').replaceChildren();
  for (let i = 0; i < 3; i++) spawnAmbient(i);
  setGateProgress(0);
}

// Vật cản nền: trôi vĩnh viễn ở 2 làn biên, không bao giờ trúng drone
function spawnAmbient(i) {
  const ob = h('span', 'r3d-obstacle ambient', AMBIENT_ICONS[i % AMBIENT_ICONS.length]);
  ob.style.left = AMBIENT_LANES[i % AMBIENT_LANES.length] + '%';
  ob.style.setProperty('--dur', (4.4 + i * 1.3).toFixed(2) + 's');
  ob.style.setProperty('--delay', (-i * 1.9).toFixed(2) + 's');
  $('#runnerObstacles').appendChild(ob);
}

// Cổng về đích ở chân trời: to dần theo tiến độ số câu ĐÃ TRẢ LỜI (không theo đúng/sai)
function setGateProgress(done) {
  const p = quiz.total ? done / quiz.total : 0;
  $('#r3dGate').style.transform = `translate(-50%, -84%) scale(${(0.55 + p * 1.05).toFixed(3)})`;
}

function spawnApproachObstacle() {
  const ob = h('span', 'r3d-obstacle approach', OBSTACLE_ICONS[Math.floor(Math.random() * OBSTACLE_ICONS.length)]);
  ob.style.left = '50%';
  $('#runnerObstacles').appendChild(ob);
  return ob;
}

// Phản ứng đường đua khi trả lời: drone đâm xuyên vật cản — luôn như nhau, không tiết lộ đúng/sai
function runnerFly() {
  const drone = $('#runnerDrone');
  drone.classList.remove('happy', 'crash');
  void drone.offsetWidth;

  const ob = spawnApproachObstacle();
  ob.addEventListener('animationend', () => {
    ob.classList.add('smash');
    ob.addEventListener('animationend', () => ob.remove(), { once: true });
    void drone.offsetWidth;
    drone.classList.add('happy');
    spawnSparks();
  }, { once: true });
}

function spawnSparks() {
  const holder = $('#runnerSparks');
  const icons = ['✨', '⭐', '💫'];
  for (let i = 0; i < 6; i++) {
    const s = h('span', 'spark', icons[i % icons.length]);
    s.style.setProperty('--sx', (Math.random() * 90 - 45).toFixed(0) + 'px');
    s.style.left = (20 + Math.random() * 60) + '%';
    s.style.top = (10 + Math.random() * 40) + '%';
    s.style.animationDelay = (Math.random() * 0.18) + 's';
    s.addEventListener('animationend', () => s.remove());
    holder.appendChild(s);
  }
}

/* ----- Hiển thị câu hỏi (do máy chủ phát, đáp án theo thứ tự gốc) ----- */
function renderQuestion(q) {
  quiz.question = q;
  quiz.locked = false;
  // Xáo vị trí hiển thị; luôn gửi lại chỉ số GỐC cho máy chủ
  quiz.order = shuffle(q.options.map((_, i) => i));

  // Drone trở lại trạng thái bình thường cho câu mới
  $('#runnerDrone').classList.remove('happy', 'crash');
  $('#runnerWorld').classList.remove('shake');

  $('#quizQuestionNo').textContent = `Câu ${q.index + 1}/${quiz.total}`;
  $('#quizMiniFill').style.width = (q.index / quiz.total * 100) + '%';
  setGateProgress(q.index);
  $('#quizQuestion').textContent = q.stem;

  const buttons = quiz.order.map((originalIndex, pos) => {
    const btn = h('button', 'answer');
    btn.type = 'button';
    btn.append(h('span', 'answer-key', String.fromCharCode(65 + pos)), h('span', '', q.options[originalIndex]));
    btn.addEventListener('click', () => submitAnswer(originalIndex, btn));
    return btn;
  });
  $('#quizAnswers').replaceChildren(...buttons);

  startTimer(q.secondsLeft);
}

/* ----- Đồng hồ đếm ngược (tính theo mốc hết giờ, bắt đầu từ secondsLeft của máy chủ) ----- */
function startTimer(secondsLeft) {
  stopTimer();
  const deadline = Date.now() + secondsLeft * 1000;
  const total = quiz.secondsPerQuestion;
  const C = 163.36; // chu vi vòng tròn r=26
  const ring = $('#timerCircle');
  const ringBox = document.querySelector('.timer-ring');

  const tick = () => {
    const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    if (left !== quiz.timeLeft) {
      quiz.timeLeft = left;
      const danger = left <= 5;
      $('#timerNumber').textContent = left;
      ring.style.strokeDashoffset = C * (1 - left / total);
      ringBox.classList.toggle('danger', danger);
      $('#quizTimerText').textContent = left + 's';
      $('#quizTimerText').classList.toggle('danger', danger);
    }
    if (left <= 0 && !quiz.locked) submitAnswer(null, null); // hết giờ
  };

  quiz.timeLeft = -1; // buộc vẽ lại lần đầu
  tick();
  quiz.timerId = setInterval(tick, 250);
}

function stopTimer() {
  if (quiz.timerId) clearInterval(quiz.timerId);
  quiz.timerId = null;
}

/* ----- Gửi đáp án (choice = chỉ số gốc, null = hết giờ) ----- */
async function submitAnswer(choice, chosenBtn) {
  if (quiz.locked) return;
  quiz.locked = true;

  const buttons = [...$$('#quizAnswers .answer')];
  buttons.forEach((btn) => { btn.disabled = true; });
  if (chosenBtn) chosenBtn.classList.add('pending');

  let res;
  try {
    res = await Api.answer({
      ...quiz.session,
      questionId: quiz.question.id,
      choice,
      awayCount: quiz.violations,
    });
  } catch (error) {
    return recoverFromAnswerError(error, buttons, chosenBtn);
  }
  stopTimer();

  // KHÔNG lộ đúng/sai: chỉ giữ dấu ô đã chọn, mờ các ô khác rồi chuyển câu
  buttons.forEach((btn) => {
    btn.classList.remove('pending');
    if (btn !== chosenBtn) btn.classList.add('dim');
  });

  $('#quizMiniFill').style.width = (res.progress.index / quiz.total * 100) + '%';
  setGateProgress(res.progress.index);
  if (res.finished) endPlay();

  runnerFly();

  setTimeout(() => {
    if (res.finished) showResult(res.result);
    else renderQuestion(res.question);
  }, res.finished ? 900 : 600);
}

async function recoverFromAnswerError(error, buttons, chosenBtn) {
  showToast(error.message, 'error');
  if (error.status === 409) {
    // Lệch trạng thái với máy chủ (vd. đã nộp câu này) -> đồng bộ lại
    quiz.locked = false;
    return resumeSavedPlay();
  }
  if (error.status === 403 || error.status === 404) {
    endPlay();
    return showQuizScreen('quizIntro');
  }
  // Lỗi mạng/máy chủ: chờ ngắn rồi cho chọn lại (hết giờ sẽ tự gửi lại)
  setTimeout(() => {
    buttons.forEach((btn) => { btn.disabled = false; });
    if (chosenBtn) chosenBtn.classList.remove('pending');
    quiz.locked = false;
  }, 2000);
}

/* ----- Kết quả: cổng chưa đóng thì KHÔNG hiện điểm (result = null); BTC chốt giờ mới công bố ----- */
function showResult(result) {
  endPlay();
  $('#quizMiniFill').style.width = '100%';
  $('#resultName').textContent = quiz.session.name;

  const rv = $('#resultViolations');
  rv.hidden = !quiz.violations;
  $('#resultViolationsCount').textContent = quiz.violations;

  const revealed = !!result;
  $('#resultDetail').hidden = !revealed;
  $('#resultPending').hidden = revealed;
  showQuizScreen('quizResult');

  const note = $('#resultSaveNote');
  note.className = 'result-note ok';

  if (revealed) {
    $('#resultScore').textContent = result.score;
    $('#resultCorrect').textContent = `${result.correctCount}/${result.total}`;
    $('#resultTime').textContent = fmtDuration(result.durationMs);
    note.textContent = '✅ Kết quả đã được công bố trên bảng vàng chung!' +
      (result.rank ? ` Hạng của bạn: #${result.rank}.` : '');

    // Vòng điểm animate (điểm tối đa lấy theo luật chơi của máy chủ)
    const C = 326.7;
    const maxScore = result.total * (game.pointsPerCorrect + game.speedBonusMax);
    $('#resultRing').style.strokeDashoffset = C; // reset trước khi animate
    requestAnimationFrame(() => {
      $('#resultRing').style.strokeDashoffset = C * (1 - Math.min(1, result.score / maxScore));
    });
    celebrate(result.correctCount === result.total);
  } else {
    $('#resultPendingTime').textContent = game && game.closesAt ? ` lúc ${fmtOpenTime(game.closesAt)}` : '';
    note.textContent = '✅ Bài làm của bạn đã được ghi nhận. Chờ Ban Tổ chức công bố nhé!';
    celebrate(false);
  }
}

/* ----- Confetti ăn mừng khi drone về đích ----- */
const CONFETTI_COLORS = ['#22d3ee', '#38bdf8', '#818cf8', '#fbbf24', '#34d399', '#f472b6'];

function celebrate(perfect) {
  const base = {
    colors: CONFETTI_COLORS,
    ticks: 160,
    gravity: 0.9,
    decay: 0.93,
    zIndex: 90,
  };

  // Hai cánh pháo hai bên + pháo giữa
  confetti({ ...base, particleCount: 80, spread: 65, startVelocity: 42, angle: 60, origin: { x: 0.1, y: 0.75 } });
  confetti({ ...base, particleCount: 80, spread: 65, startVelocity: 42, angle: 120, origin: { x: 0.9, y: 0.75 } });
  setTimeout(() => {
    confetti({ ...base, particleCount: 110, spread: 100, startVelocity: 38, origin: { x: 0.5, y: 0.55 } });
  }, 220);

  // Đủ chuẩn cả bài -> thêm waves sao + sóng confetti kép
  if (perfect) {
    setTimeout(() => {
      confetti({ ...base, particleCount: 70, spread: 110, shapes: ['star'], scalar: 1.25, origin: { x: 0.5, y: 0.5 } });
      confetti({ ...base, particleCount: 60, spread: 90, startVelocity: 30, origin: { x: 0.35, y: 0.65 } });
      confetti({ ...base, particleCount: 60, spread: 90, startVelocity: 30, origin: { x: 0.65, y: 0.65 } });
    }, 550);
  }
}

/* ============================================================
   BẢNG VÀNG (máy chủ đã xếp hạng sẵn)
   ============================================================ */
async function loadLeaderboard() {
  try {
    const data = await refreshGame();
    const players = $('#lbPlayers');
    players.hidden = false;
    players.textContent = `👥 ${data.stats.players} người đã tham gia • ${data.stats.finished} người hoàn thành`;

    // Bảng vàng chỉ công bố khi cổng đóng (máy chủ cũng chỉ trả danh sách lúc đó)
    const open = game.status === 'CLOSED';
    $('#lbWait').hidden = open;
    $('#podium').hidden = !open;
    $('#lbCard').hidden = !open;
    if (open) {
      renderLeaderboard(data.leaderboard);
    } else {
      $('#lbWaitTime').textContent = game.closesAt ? ` (dự kiến lúc ${fmtOpenTime(game.closesAt)})` : '';
      $('#lbBody').replaceChildren();
    }
  } catch (error) {
    showToast(error.message, 'error');
  }
}

function renderLeaderboard(list) {
  const body = $('#lbBody');
  const podium = $('#podium');

  if (!list.length) {
    podium.hidden = true;
    body.replaceChildren(h('div', 'lb-empty', 'Chưa có kết quả nào. Hãy là người đầu tiên chinh phục thử thách! 🚀'));
    return;
  }

  // Bục vinh danh Top 3
  podium.hidden = false;
  ['1', '2', '3'].forEach((pos) => {
    const row = list[Number(pos) - 1];
    document.querySelector('.podium-item.pos-' + pos).style.display = row ? '' : 'none';
    if (!row) return;
    $('#podName' + pos).textContent = row.name;
    $('#podSchool' + pos).textContent = row.school;
    $('#podScore' + pos).textContent = row.score + ' điểm';
  });

  // Danh sách
  body.replaceChildren(...list.map((row, i) => {
    const rowEl = h('div', 'lb-row' + (row.rank <= 3 ? ' top' + row.rank : ''));
    rowEl.style.animationDelay = (i * 0.04) + 's';
    const rankCell = h('div');
    rankCell.append(h('span', 'lb-rank', row.rank <= 3 ? ['🥇', '🥈', '🥉'][row.rank - 1] : row.rank));
    rowEl.append(
      rankCell,
      h('div', 'lb-name', row.name),
      h('div', 'lb-school', row.school),
      h('div', 'lb-stat', `${row.correctCount}/${row.total}`),
      h('div', 'lb-stat', fmtDuration(row.durationMs)),
      h('div', 'lb-score', row.score),
    );
    return rowEl;
  }));
}

// Tự động làm mới khi đang xem bảng vàng (dừng khi tab bị ẩn)
setInterval(() => {
  if (!document.hidden && !$('#view-leaderboard').hidden) loadLeaderboard();
}, CONFIG.REFRESH_LEADERBOARD_SEC * 1000);

/* ============================================================
   GỬI CÂU HỎI
   ============================================================ */
$('#askContent').addEventListener('input', (e) => {
  $('#askCharCount').textContent = e.target.value.length;
});

$('#askForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const name = $('#askName').value.trim();
  const school = $('#askSchool').value.trim();
  const content = $('#askContent').value.trim();
  const err = $('#askError');

  err.hidden = true;
  if (name.length < 2) return showError(err, 'Vui lòng nhập họ tên đầy đủ.');
  if (school.length < 2) return showError(err, 'Vui lòng nhập tên trường.');
  if (content.length < 5) return showError(err, 'Vui lòng nhập nội dung câu hỏi.');

  try {
    await busy($('#btnSendQuestion'), 'Đang gửi...', () => Api.ask({ name, school, content }));
  } catch (error) {
    return showError(err, error.message);
  }

  $('#askForm').reset();
  $('#askCharCount').textContent = '0';
  $('#askForm').hidden = true;
  $('#askSuccess').hidden = false;
  window.scrollTo({ top: 0 });
  celebrate(false);
});

$('#btnAskAgain').addEventListener('click', () => {
  $('#askSuccess').hidden = true;
  $('#askForm').hidden = false;
});

/* ---------- Khởi động ---------- */
fillEventInfo();
watchReveals();
navigate();

// Tải luật chơi/trạng thái game rồi mới tiếp tục lượt đang dở (nếu có)
refreshGame()
  .catch((error) => setGameNote(error.message, error.status === 404))
  .then(resumeSavedPlay);
