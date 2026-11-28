/* ============================================================
   GỌI API MINIGAME CỦA MÁY CHỦ TNTH
   Lỗi trả về dạng { ok:false, error } -> ném Error có message + status.
   ============================================================ */

'use strict';

function apiError(message, status) {
  return Object.assign(new Error(message), { status });
}

// Hàm gọi chung: path nối sau /api/minigame/<GAME_CODE>
async function request(path, body) {
  let res;
  try {
    res = await fetch(`${CONFIG.API_BASE}/${CONFIG.GAME_CODE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch (_) {
    throw apiError('Không kết nối được máy chủ. Vui lòng kiểm tra mạng rồi thử lại.', 0);
  }

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok === false) {
    // 429 và các lỗi khác: ưu tiên thông điệp của máy chủ
    const fallback = res.status === 429
      ? 'Bạn thao tác quá nhanh, vui lòng đợi giây lát rồi thử lại.'
      : 'Máy chủ đang bận, vui lòng thử lại sau.';
    throw apiError((data && data.error) || fallback, res.status);
  }
  return data;
}

const Api = {
  getGame: () => request(''),
  startPlay: ({ name, school, phone }) => request('/bat-dau', { name, school, phone }),
  resumePlay: ({ playId, token }) => request('/bat-dau', { playId, token }),
  answer: ({ playId, token, questionId, choice, awayCount }) =>
    request('/tra-loi', { playId, token, questionId, choice, awayCount }),
  ask: ({ name, school, content }) => request('/hoi-dap', { name, school, content }),
};
