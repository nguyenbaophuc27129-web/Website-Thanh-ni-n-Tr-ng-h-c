import { errorResponse } from "@/lib/server/public-actions";
import { clientIpOf } from "@/lib/server/client-ip";
import { startPlay, okJson, readJsonBody } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/minigame/[code]/bat-dau — tạo lượt chơi mới hoặc tiếp tục lượt dở */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return okJson(await startPlay(code, await readJsonBody(request), clientIpOf(request)));
  } catch (err) {
    return errorResponse(err, "MINIGAME-BAT-DAU");
  }
}
