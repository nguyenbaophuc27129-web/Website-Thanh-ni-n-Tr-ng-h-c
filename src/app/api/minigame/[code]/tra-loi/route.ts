import { errorResponse } from "@/lib/server/public-actions";
import { answerQuestion, okJson, readJsonBody } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/minigame/[code]/tra-loi — gửi đáp án câu hiện tại (máy chủ chấm) */
export async function POST(request: Request, { params }: { params: Promise<{ code: string }> }) {
  try {
    const { code } = await params;
    return okJson(await answerQuestion(code, await readJsonBody(request)));
  } catch (err) {
    return errorResponse(err, "MINIGAME-TRA-LOI");
  }
}
