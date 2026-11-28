import { errorResponse } from "@/lib/server/public-actions";
import { clientIpOf } from "@/lib/server/client-ip";
import { submitQna, okJson, readJsonBody } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/minigame/[code]/hoi-dap — khán giả gửi câu hỏi cho Ban Tổ chức */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return okJson(await submitQna(code, await readJsonBody(request), clientIpOf(request)));
  } catch (err) {
    return errorResponse(err, "MINIGAME-HOI-DAP");
  }
}
