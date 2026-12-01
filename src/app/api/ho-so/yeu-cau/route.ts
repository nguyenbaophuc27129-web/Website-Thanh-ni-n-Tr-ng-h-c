import { NextRequest, NextResponse } from "next/server";
import { dbEnabled, query } from "@/lib/db";
import { SESSION_COOKIE, sessionFromToken, type SessionDto } from "@/lib/server/auth";

export const runtime = "nodejs";

/**
 * Yêu cầu sửa thông tin qua xác nhận đơn vị (góp ý 01/12/2026):
 *  • INFO — sửa chức vụ trong Đoàn → đơn vị HIỆN TẠI xác nhận.
 *  • UNIT — chuyển đơn vị → đơn vị MỚI xác nhận.
 * Đơn vị chịu trách nhiệm duyệt không có tài khoản quản trị riêng → TW duyệt.
 */

type RequestKind = "INFO" | "UNIT";

interface AcrRow {
  id: number;
  account_id: number;
  request_kind: RequestKind;
  current_org_unit_id: number;
  new_contact_position: string | null;
  new_org_unit_id: number | null;
  note: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reject_reason: string | null;
  created_at: Date;
  decided_at: Date | null;
  requester_name: string;
  requester_username: string;
  requester_class: string | null;
  requester_position: string | null;
  current_org_name: string;
  new_org_name: string | null;
  decided_by_name: string | null;
}

const SELECT_SQL = `
  SELECT r.id, r.account_id, r.request_kind, r.current_org_unit_id,
         r.new_contact_position, r.new_org_unit_id, r.note, r.status,
         r.reject_reason, r.created_at, r.decided_at,
         a.contact_person AS requester_name, a.username AS requester_username,
         a.class_name AS requester_class, a.contact_position AS requester_position,
         cu.name AS current_org_name, nu.name AS new_org_name,
         d.contact_person AS decided_by_name
  FROM account_change_requests r
  JOIN accounts a ON a.id = r.account_id
  JOIN org_units cu ON cu.id = r.current_org_unit_id
  LEFT JOIN org_units nu ON nu.id = r.new_org_unit_id
  LEFT JOIN accounts d ON d.id = r.decided_by_account_id`;

const toDto = (r: AcrRow) => ({
  id: Number(r.id),
  accountId: Number(r.account_id),
  kind: r.request_kind,
  status: r.status,
  note: r.note ?? "",
  newContactPosition: r.new_contact_position ?? "",
  newOrgUnitId: r.new_org_unit_id != null ? Number(r.new_org_unit_id) : null,
  newOrgUnitName: r.new_org_name ?? "",
  currentOrgUnitId: Number(r.current_org_unit_id),
  currentOrgUnitName: r.current_org_name,
  requesterName: r.requester_name ?? r.requester_username,
  requesterUsername: r.requester_username,
  requesterClass: r.requester_class ?? "",
  requesterPosition: r.requester_position ?? "",
  rejectReason: r.reject_reason ?? "",
  decidedByName: r.decided_by_name ?? "",
  createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
  decidedAt: r.decided_at instanceof Date ? r.decided_at.toISOString() : r.decided_at ? String(r.decided_at) : "",
});

const sessionOf = (request: NextRequest) => {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  return token ? sessionFromToken(token) : Promise.resolve<SessionDto | null>(null);
};

/** GET /api/ho-so/yeu-cau          — yêu cầu thuộc phạm vi duyệt của tôi (quản trị).
 *  GET /api/ho-so/yeu-cau?mine=1   — yêu cầu của chính tôi (đoàn viên theo dõi tiến trình). */
export async function GET(request: NextRequest) {
  if (!dbEnabled()) return NextResponse.json({ ok: false, error: "DB_UNAVAILABLE" }, { status: 503 });
  const session = await sessionOf(request);
  if (!session) return NextResponse.json({ ok: false, error: "YÊU CẦU ĐĂNG NHẬP" }, { status: 401 });

  if (request.nextUrl.searchParams.get("mine") === "1") {
    const rows = await query<AcrRow>(
      `${SELECT_SQL} WHERE r.account_id = $1 ORDER BY r.status = 'PENDING' DESC, r.id DESC LIMIT 20`,
      [session.accountId],
    );
    return NextResponse.json({ ok: true, items: rows.map(toDto) });
  }

  if (session.role === "DOAN_VIEN") {
    return NextResponse.json({ ok: false, error: "CHỈ QUẢN TRỊ VIÊN XEM YÊU CẦU DUYỆT" }, { status: 403 });
  }

  const isTw = session.role === "QUAN_TRI_TW";
  const where = isTw
    ? "WHERE r.status IN ('PENDING','APPROVED','REJECTED')"
    : `WHERE (r.request_kind = 'INFO' AND r.current_org_unit_id = $1
         OR r.request_kind = 'UNIT' AND r.new_org_unit_id = $1)`;
  const rows = await query<AcrRow>(
    `${SELECT_SQL} ${where} ORDER BY (r.status = 'PENDING') DESC, r.id DESC LIMIT 100`,
    isTw ? [] : [session.orgUnitId],
  );
  return NextResponse.json({ ok: true, items: rows.map(toDto) });
}

/** POST /api/ho-so/yeu-cau — đoàn viên gửi yêu cầu chờ đơn vị xác nhận */
export async function POST(request: NextRequest) {
  if (!dbEnabled()) return NextResponse.json({ ok: false, error: "DB_UNAVAILABLE" }, { status: 503 });
  const session = await sessionOf(request);
  if (!session) return NextResponse.json({ ok: false, error: "YÊU CẦU ĐĂNG NHẬP" }, { status: 401 });
  if (session.role !== "DOAN_VIEN") {
    return NextResponse.json(
      { ok: false, error: "TÀI KHOẢN CÁN BỘ SỬA TRỰC TIẾP QUA QUẢN TRỊ PHÂN QUYỀN" },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { kind?: RequestKind; contactPosition?: string; newOrgUnitId?: number; note?: string }
    | null;
  const kind = body?.kind === "UNIT" ? "UNIT" : body?.kind === "INFO" ? "INFO" : null;
  if (!kind) return NextResponse.json({ ok: false, error: "LOẠI YÊU CẦU KHÔNG HỢP LỆ" }, { status: 400 });

  const dup = await query<{ id: number }>(
    "SELECT id FROM account_change_requests WHERE account_id = $1 AND request_kind = $2 AND status = 'PENDING' LIMIT 1",
    [session.accountId, kind],
  );
  if (dup[0]) {
    return NextResponse.json(
      { ok: false, error: "BẠN CÓ YÊU CẦU CÙNG LOẠI ĐANG CHỜ XÁC NHẬN" },
      { status: 409 },
    );
  }

  const note = String(body?.note ?? "").trim().slice(0, 300) || null;
  let approverUnitId: number;
  let newPosition: string | null = null;
  let newUnitId: number | null = null;

  if (kind === "INFO") {
    newPosition = String(body?.contactPosition ?? "").trim();
    if (!newPosition || newPosition.length > 150) {
      return NextResponse.json({ ok: false, error: "NHẬP CHỨC VỤ MỚI (TỐI ĐA 150 KÝ TỰ)" }, { status: 400 });
    }
    approverUnitId = session.orgUnitId;
  } else {
    newUnitId = Number(body?.newOrgUnitId);
    if (!newUnitId || newUnitId === session.orgUnitId) {
      return NextResponse.json({ ok: false, error: "CHỌN ĐƠN VỊ MỚI KHÁC ĐƠN VỊ HIỆN TẠI" }, { status: 400 });
    }
    const unit = await query<{ org_level: number }>(
      "SELECT org_level FROM org_units WHERE id = $1 AND is_active AND deleted_at IS NULL LIMIT 1",
      [newUnitId],
    );
    if (!unit[0]) return NextResponse.json({ ok: false, error: "ĐƠN VỊ MỚI KHÔNG HỢP LỆ" }, { status: 400 });
    if (Number(unit[0].org_level) !== 4) {
      return NextResponse.json({ ok: false, error: "ĐOÀN VIÊN CHỈ CHUYỂN GIỮA CÁC TRƯỜNG HỌC" }, { status: 400 });
    }
    approverUnitId = newUnitId;
  }

  const inserted = await query<{ id: number }>(
    `INSERT INTO account_change_requests
       (account_id, request_kind, current_org_unit_id, new_contact_position, new_org_unit_id, note)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [session.accountId, kind, session.orgUnitId, newPosition, newUnitId, note],
  );

  // Thông báo cho tài khoản quản trị của đơn vị chịu trách nhiệm duyệt;
  // đơn vị chưa có tài khoản quản trị riêng → thông báo cho quản trị TW duyệt.
  const approvers = await query<{ id: number }>(
    `SELECT id FROM accounts
     WHERE org_unit_id = $1 AND status = 'ACTIVE' AND deleted_at IS NULL AND role_code <> 'DOAN_VIEN'`,
    [approverUnitId],
  );
  const targets = approvers.length > 0
    ? approvers.map((r) => Number(r.id))
    : (await query<{ id: number }>(
        "SELECT id FROM accounts WHERE role_code = 'QUAN_TRI_TW' AND status = 'ACTIVE' AND deleted_at IS NULL",
      )).map((r) => Number(r.id));

  const title =
    kind === "INFO"
      ? `Yêu cầu xác nhận chức vụ mới — ${session.contactPerson}`
      : `Yêu cầu chuyển đơn vị — ${session.contactPerson}`;
  const message =
    kind === "INFO"
      ? `${session.contactPerson} (${session.orgUnitName}) đề nghị xác nhận chức vụ mới: "${newPosition}".`
      : `${session.contactPerson} xin chuyển đơn vị từ ${session.orgUnitName} sang đơn vị khác.`;

  for (const target of targets) {
    await query(
      `INSERT INTO notifications (recipient_account_id, notification_type, title, message, ref_type, ref_id, link_url)
       VALUES ($1, 'SYSTEM', $2, $3, 'ACCOUNT_CHANGE', $4, '/quan-tri/duyet-doan-vien')`,
      [target, title, message, Number(inserted[0].id)],
    );
  }

  return NextResponse.json({ ok: true, id: Number(inserted[0].id) });
}

/** PATCH /api/ho-so/yeu-cau?id= — đơn vị chịu trách nhiệm (hoặc TW) duyệt / từ chối */
export async function PATCH(request: NextRequest) {
  if (!dbEnabled()) return NextResponse.json({ ok: false, error: "DB_UNAVAILABLE" }, { status: 503 });
  const session = await sessionOf(request);
  if (!session) return NextResponse.json({ ok: false, error: "YÊU CẦU ĐĂNG NHẬP" }, { status: 401 });
  if (session.role === "DOAN_VIEN") {
    return NextResponse.json({ ok: false, error: "CHỈ QUẢN TRỊ VIÊN DUYỆT YÊU CẦU" }, { status: 403 });
  }

  const id = Number(request.nextUrl.searchParams.get("id"));
  const body = (await request.json().catch(() => null)) as
    | { action?: "approve" | "reject"; rejectReason?: string }
    | null;
  const action = body?.action === "reject" ? "reject" : body?.action === "approve" ? "approve" : null;
  if (!id || !action) return NextResponse.json({ ok: false, error: "DỮ LIỆU KHÔNG HỢP LỆ" }, { status: 400 });

  const rows = await query<AcrRow>(`${SELECT_SQL} WHERE r.id = $1 LIMIT 1`, [id]);
  const req = rows[0];
  if (!req) return NextResponse.json({ ok: false, error: "KHÔNG TÌM THẤY YÊU CẦU" }, { status: 404 });
  if (req.status !== "PENDING") {
    return NextResponse.json({ ok: false, error: "YÊU CẦU ĐÃ ĐƯỢC XỬ LÝ" }, { status: 409 });
  }

  const isTw = session.role === "QUAN_TRI_TW";
  const isApprover =
    isTw ||
    (req.request_kind === "INFO" && Number(req.current_org_unit_id) === session.orgUnitId) ||
    (req.request_kind === "UNIT" && req.new_org_unit_id != null && Number(req.new_org_unit_id) === session.orgUnitId);
  if (!isApprover) {
    return NextResponse.json({ ok: false, error: "ĐƠN VỊ CỦA BẠN KHÔNG PHỤ TRÁCH DUYỆT YÊU CẦU NÀY" }, { status: 403 });
  }

  if (action === "reject") {
    const reason = String(body?.rejectReason ?? "").trim().slice(0, 300) || "Không ghi rõ lý do";
    await query(
      `UPDATE account_change_requests
       SET status = 'REJECTED', decided_by_account_id = $1, reject_reason = $2, decided_at = now(), updated_at = now()
       WHERE id = $3`,
      [session.accountId, reason, id],
    );
    await query(
      `INSERT INTO notifications (recipient_account_id, notification_type, title, message, ref_type, ref_id, link_url)
       VALUES ($1, 'SYSTEM', $2, $3, 'ACCOUNT_CHANGE', $4, '/tai-khoan')`,
      [
        Number(req.account_id),
        "Yêu cầu sửa thông tin chưa được xác nhận",
        `${req.request_kind === "INFO" ? "Chức vụ mới" : "Yêu cầu chuyển đơn vị"} của bạn chưa được đơn vị xác nhận. Lý do: ${reason}`,
        id,
      ],
    );
    return NextResponse.json({ ok: true });
  }

  // Duyệt — áp thay đổi vào tài khoản
  if (req.request_kind === "INFO") {
    await query(
      "UPDATE accounts SET contact_position = $1, updated_at = now() WHERE id = $2",
      [req.new_contact_position, req.account_id],
    );
  } else {
    // Đơn vị hiện tại phải trùng thời điểm gửi — tránh ghi đè khi tài khoản đã chuyển chỗ khác
    const still = await query<{ org_unit_id: number }>(
      "SELECT org_unit_id FROM accounts WHERE id = $1 LIMIT 1",
      [req.account_id],
    );
    if (!still[0] || Number(still[0].org_unit_id) !== Number(req.current_org_unit_id)) {
      return NextResponse.json(
        { ok: false, error: "TÀI KHOẢN ĐÃ THAY ĐỔI ĐƠN VỊ — HÃY TỪ CHỐI YÊU CẦU NÀY" },
        { status: 409 },
      );
    }
    await query(
      "UPDATE accounts SET org_unit_id = $1, updated_at = now() WHERE id = $2",
      [req.new_org_unit_id, req.account_id],
    );
  }

  await query(
    `UPDATE account_change_requests
     SET status = 'APPROVED', decided_by_account_id = $1, decided_at = now(), updated_at = now()
     WHERE id = $2`,
    [session.accountId, id],
  );
  await query(
    `INSERT INTO notifications (recipient_account_id, notification_type, title, message, ref_type, ref_id, link_url)
     VALUES ($1, 'SYSTEM', $2, $3, 'ACCOUNT_CHANGE', $4, '/tai-khoan')`,
    [
      Number(req.account_id),
      req.request_kind === "INFO" ? "Chức vụ mới đã được đơn vị xác nhận" : "Đã chuyển sang đơn vị mới",
      req.request_kind === "INFO"
        ? `Đơn vị đã xác nhận chức vụ mới của bạn: "${req.new_contact_position}".`
        : `Đơn vị mới đã xác nhận — bạn giờ là đoàn viên của ${req.new_org_name}.`,
      id,
    ],
  );
  return NextResponse.json({ ok: true });
}
