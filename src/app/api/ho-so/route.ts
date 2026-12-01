import { NextRequest, NextResponse } from "next/server";
import { dbEnabled, query } from "@/lib/db";
import { SESSION_COOKIE, sessionFromToken } from "@/lib/server/auth";

export const runtime = "nodejs";

/**
 * PATCH /api/ho-so — Đoàn viên tự sửa HỌ TÊN / LỚP của chính mình (áp dụng NGAY, không cần duyệt).
 * Chức vụ và chuyển đơn vị đi theo luồng xác nhận ở /api/ho-so/yeu-cau (góp ý 01/12/2026).
 */
export async function PATCH(request: NextRequest) {
  if (!dbEnabled()) return NextResponse.json({ ok: false, error: "DB_UNAVAILABLE" }, { status: 503 });
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const session = token ? await sessionFromToken(token) : null;
  if (!session) return NextResponse.json({ ok: false, error: "YÊU CẦU ĐĂNG NHẬP" }, { status: 401 });
  if (session.role !== "DOAN_VIEN") {
    return NextResponse.json(
      { ok: false, error: "CHỈ ĐOÀN VIÊN TỰ SỬA — TÀI KHOẢN CÁN BỘ SỬA QUA QUẢN TRỊ PHÂN QUYỀN" },
      { status: 403 },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { contactPerson?: string; className?: string }
    | null;
  const contactPerson = String(body?.contactPerson ?? "").trim().replace(/\s+/g, " ");
  const className = String(body?.className ?? "").trim();
  if (contactPerson.length < 2 || contactPerson.length > 150) {
    return NextResponse.json({ ok: false, error: "HỌ TÊN 2–150 KÝ TỰ" }, { status: 400 });
  }
  if (className.length > 100) {
    return NextResponse.json({ ok: false, error: "LỚP TỐI ĐA 100 KÝ TỰ" }, { status: 400 });
  }

  await query(
    "UPDATE accounts SET contact_person = $1, class_name = $2, updated_at = now() WHERE id = $3",
    [contactPerson, className || null, session.accountId],
  );
  return NextResponse.json({ ok: true });
}
