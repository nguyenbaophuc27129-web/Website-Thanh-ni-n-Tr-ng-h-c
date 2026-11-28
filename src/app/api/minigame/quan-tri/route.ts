import { errorResponse } from "@/lib/server/public-actions";
import { adminListGames, adminMutate, okJson, readJsonBody, requireManager } from "@/lib/server/minigame";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/minigame/quan-tri — danh sách game (cần quyền minigame.manage) */
export async function GET(request: Request) {
  try {
    await requireManager(request);
    return okJson(await adminListGames());
  } catch (err) {
    return errorResponse(err, "MINIGAME-QT-LIST");
  }
}

/** POST /api/minigame/quan-tri — { action: saveGame | saveQuestion | deleteQuestion | deletePlay | deleteQna, ... } */
export async function POST(request: Request) {
  try {
    const meta = await requireManager(request);
    return okJson(await adminMutate(meta, await readJsonBody(request)));
  } catch (err) {
    return errorResponse(err, "MINIGAME-QT-POST");
  }
}
