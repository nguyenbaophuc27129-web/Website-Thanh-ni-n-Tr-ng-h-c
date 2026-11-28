import { errorResponse } from "@/lib/server/public-actions";
import { getPublicBoard, okJson } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/minigame/[code] — thông tin game + bảng vàng (cache bộ nhớ ~10 giây) */
export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return okJson({ ...(await getPublicBoard(code)) });
  } catch (err) {
    return errorResponse(err, "MINIGAME-GET");
  }
}
