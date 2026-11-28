import { NextResponse } from "next/server";
import { errorResponse } from "@/lib/server/public-actions";
import { adminExportXlsx, requireManager } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/minigame/quan-tri/[code]/xuat — .xlsx: Xếp hạng, Chi tiết đáp án, Hỏi đáp (có SĐT → ghi audit) */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const meta = await requireManager(request);
    const { code } = await params;
    const { buffer, filename } = await adminExportXlsx(meta, code);
    return new NextResponse(buffer as unknown as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err, "MINIGAME-QT-XUAT");
  }
}
