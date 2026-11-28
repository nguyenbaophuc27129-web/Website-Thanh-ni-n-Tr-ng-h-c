import { errorResponse } from "@/lib/server/public-actions";
import { adminGetGame, okJson, requireManager } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/minigame/quan-tri/[code] — game + câu hỏi (có đáp án) + lượt chơi (có SĐT) + hỏi đáp */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    await requireManager(request);
    const { code } = await params;
    return okJson(await adminGetGame(code));
  } catch (err) {
    return errorResponse(err, "MINIGAME-QT-GET");
  }
}
