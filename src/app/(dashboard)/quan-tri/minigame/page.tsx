"use client";

/**
 * Quản trị Minigame sự kiện — soạn câu hỏi, xem kết quả theo thời gian thực, xuất Excel, xoá lượt kẹt, xem hỏi đáp.
 * Gọi thẳng /api/minigame/quan-tri (cần quyền minigame.manage), KHÔNG đi qua store / đồng bộ /api/store.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Gamepad2, Plus, Pencil, Trash2, Download, Settings2, Loader2, Users, CheckCircle2, Eye, Check,
  ListChecks, Trophy, MessageCircleQuestion, AlertTriangle,
} from "lucide-react";
import { useToast } from "@/lib/toast-context";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge, type Tone } from "@/components/ui/badge";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Tabs } from "@/components/ui/tabs";
import { StatCard } from "@/components/dashboard/stat-card";
import { TableWrap, THead, Th, Tr, Td, EmptyRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";

const API = "/api/minigame/quan-tri";
/** Tự làm mới tab Kết quả */
const REFRESH_MS = 15_000;
const OPTIONS_MIN = 2;
const OPTIONS_MAX = 6;

type GameStatus = "DRAFT" | "OPEN" | "CLOSED";
/** Trạng thái hiệu lực do máy chủ tính (trạng thái + lịch mở/đóng) */
type EffectiveStatus = GameStatus | "UPCOMING";
type Tab = "questions" | "results" | "qna";

interface Game {
  id: number; code: string; title: string; status: GameStatus;
  secondsPerQuestion: number; pointsPerCorrect: number; speedBonusMax: number; leaderboardSize: number;
  opensAt: string | null; closesAt: string | null; effectiveStatus: EffectiveStatus;
  qnaOpensAt: string | null; qnaClosesAt: string | null; qnaStatus: "UPCOMING" | "OPEN" | "ENDED";
  questionCount: number; playCount: number; finishedCount: number;
}
interface Question { id: number; gameId: number; position: number; stem: string; options: string[]; correctIndex: number }
interface PlayAnswer { questionId: number; choice: number | null; correct: boolean; secLeft: number; gained: number; at?: string }
interface Play {
  id: number; name: string; school: string; phone: string; status: "IN_PROGRESS" | "FINISHED"; rank: number | null;
  currentIndex: number; total: number; correctCount: number; score: number; durationMs: number; awayCount: number;
  answers: PlayAnswer[]; startedAt: string; finishedAt: string | null;
}
interface Qna { id: number; name: string; school: string; content: string; createdAt: string }
interface Detail { game: Game; questions: Question[]; plays: Play[]; qna: Qna[] }

const STATUS_LABEL: Record<GameStatus, string> = { DRAFT: "Nháp", OPEN: "Đang mở", CLOSED: "Đã đóng" };
const EFFECTIVE_LABEL: Record<EffectiveStatus, string> = { DRAFT: "Chưa mở", UPCOMING: "Sắp mở", OPEN: "Đang mở", CLOSED: "Đã kết thúc" };
const EFFECTIVE_TONE: Record<EffectiveStatus, Tone> = { DRAFT: "gray", UPCOMING: "blue", OPEN: "green", CLOSED: "orange" };

/** Lịch mở/đóng nhập và hiển thị theo giờ Việt Nam (UTC+7, không đổi giờ mùa) — không phụ thuộc múi giờ máy người dùng */
const VN_OFFSET_HOURS = 7;
const VN_OFFSET_SUFFIX = `+0${VN_OFFSET_HOURS}:00`;
/** ISO → "YYYY-MM-DDTHH:mm" giờ VN (giá trị ô datetime-local) */
const isoToVnInput = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + VN_OFFSET_HOURS * 3_600_000).toISOString().slice(0, 16) : "";
/** "YYYY-MM-DDTHH:mm" giờ VN → ISO có múi giờ; rỗng → null */
const vnInputToIso = (v: string) => (v ? `${v}:00${VN_OFFSET_SUFFIX}` : null);
/** ISO → "HH:mm dd/MM/yyyy" giờ VN */
const fmtVn = (iso: string) => {
  const [d, t] = isoToVnInput(iso).split("T");
  const [y, m, day] = d.split("-");
  return `${t} ${day}/${m}/${y}`;
};

const fmtSeconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const letter = (i: number) => String.fromCharCode(65 + i);

/** Gọi API quản trị; lỗi mạng / lỗi máy chủ đều đưa về { ok:false, error } */
async function call<T extends object>(url: string, init?: RequestInit): Promise<({ ok: true } & T) | { ok: false; error: string }> {
  try {
    const res = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { ok: false, error: data?.error ?? `Lỗi máy chủ (${res.status})` };
    return data;
  } catch {
    return { ok: false, error: "Không kết nối được máy chủ." };
  }
}

const post = <T extends object>(body: Record<string, unknown>) =>
  call<T>(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

interface GameForm { id: number | null; code: string; title: string; status: GameStatus; secondsPerQuestion: string; pointsPerCorrect: string; speedBonusMax: string; leaderboardSize: string; opensAt: string; closesAt: string; qnaOpensAt: string; qnaClosesAt: string }
const EMPTY_GAME: GameForm = { id: null, code: "", title: "", status: "DRAFT", secondsPerQuestion: "20", pointsPerCorrect: "100", speedBonusMax: "50", leaderboardSize: "20", opensAt: "", closesAt: "", qnaOpensAt: "", qnaClosesAt: "" };

const gameToForm = (g: Game): GameForm => ({
  id: g.id, code: g.code, title: g.title, status: g.status,
  secondsPerQuestion: String(g.secondsPerQuestion), pointsPerCorrect: String(g.pointsPerCorrect),
  speedBonusMax: String(g.speedBonusMax), leaderboardSize: String(g.leaderboardSize),
  opensAt: isoToVnInput(g.opensAt), closesAt: isoToVnInput(g.closesAt),
  qnaOpensAt: isoToVnInput(g.qnaOpensAt), qnaClosesAt: isoToVnInput(g.qnaClosesAt),
});

interface QuestionForm { id: number | null; stem: string; options: string[]; correctIndex: number; position: string }
const EMPTY_QUESTION: QuestionForm = { id: null, stem: "", options: ["", "", "", ""], correctIndex: 0, position: "" };

export default function QuanTriMinigamePage() {
  const { toast } = useToast();
  const [games, setGames] = useState<Game[]>([]);
  const [code, setCode] = useState("");
  const [loaded, setLoaded] = useState<Detail | null>(null);
  /** Bỏ dữ liệu của minigame đã chọn trước đó khi vừa đổi lựa chọn */
  const detail = loaded?.game.code === code ? loaded : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("questions");

  const [gameForm, setGameForm] = useState<GameForm | null>(null);
  const [qForm, setQForm] = useState<QuestionForm | null>(null);
  const [viewPlay, setViewPlay] = useState<Play | null>(null);

  // Dùng .then (không async/await) để setState chỉ chạy trong callback, không đồng bộ trong effect
  const loadGames = useCallback((preferCode?: string) =>
    call<{ games: Game[] }>(API).then((res) => {
      if (res.ok) {
        setGames(res.games);
        setCode((cur) => preferCode ?? (res.games.some((g) => g.code === cur) ? cur : (res.games[0]?.code ?? "")));
      } else {
        toast(res.error, "warning");
      }
      setLoading(false);
    }), [toast]);

  const loadDetail = useCallback((c: string, silent = false) =>
    call<Detail>(`${API}/${encodeURIComponent(c)}`).then((res) => {
      if (res.ok) setLoaded({ game: res.game, questions: res.questions, plays: res.plays, qna: res.qna });
      else if (!silent) toast(res.error, "warning");
    }), [toast]);

  useEffect(() => { void loadGames(); }, [loadGames]);
  useEffect(() => {
    if (code) void loadDetail(code);
  }, [code, loadDetail]);

  // Tab Kết quả tự làm mới (bỏ qua khi tab trình duyệt đang ẩn)
  useEffect(() => {
    if (tab !== "results" || !code) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void loadDetail(code, true);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [tab, code, loadDetail]);

  const refreshAll = async (c = code) => {
    await Promise.all([loadGames(c), c ? loadDetail(c, true) : Promise.resolve()]);
  };

  /** Chạy 1 thao tác ghi: báo lỗi / thành công rồi nạp lại dữ liệu */
  const run = async (body: Record<string, unknown>, okMsg: string, nextCode?: string): Promise<boolean> => {
    setBusy(true);
    const res = await post(body);
    setBusy(false);
    if (!res.ok) {
      toast(res.error, "warning");
      return false;
    }
    toast(okMsg, "success");
    await refreshAll(nextCode ?? code);
    return true;
  };

  const game = detail?.game;
  const hasPlays = (game?.playCount ?? 0) > 0;
  const questionNo = useMemo(() => new Map((detail?.questions ?? []).map((q, i) => [q.id, i + 1] as const)), [detail]);

  /* ===== Cài đặt game ===== */
  const saveGame = async () => {
    if (!gameForm) return;
    const f = gameForm;
    const ok = await run(
      {
        action: "saveGame", id: f.id, code: f.code.trim().toLowerCase(), title: f.title, status: f.status,
        secondsPerQuestion: f.secondsPerQuestion, pointsPerCorrect: f.pointsPerCorrect,
        speedBonusMax: f.speedBonusMax, leaderboardSize: f.leaderboardSize,
        opensAt: vnInputToIso(f.opensAt), closesAt: vnInputToIso(f.closesAt),
        qnaOpensAt: vnInputToIso(f.qnaOpensAt), qnaClosesAt: vnInputToIso(f.qnaClosesAt),
      },
      f.id ? "Đã lưu cài đặt minigame." : "Đã tạo minigame.",
      f.id ? undefined : f.code.trim().toLowerCase(),
    );
    if (ok) setGameForm(null);
  };

  const toggleStatus = async (g: Game) => {
    const next: GameStatus = g.status === "OPEN" ? "CLOSED" : "OPEN";
    if (next === "OPEN" && g.questionCount === 0) {
      toast("Minigame chưa có câu hỏi — hãy thêm câu hỏi trước khi mở.", "warning");
      return;
    }
    await run({ action: "saveGame", ...g, status: next }, next === "OPEN" ? "Đã mở minigame — người chơi vào được." : "Đã đóng minigame.");
  };

  /* ===== Câu hỏi ===== */
  const openQuestion = (q?: Question) =>
    setQForm(q ? { id: q.id, stem: q.stem, options: [...q.options], correctIndex: q.correctIndex, position: String(q.position) } : { ...EMPTY_QUESTION, options: ["", "", "", ""] });

  const setOption = (i: number, v: string) => setQForm((f) => f && { ...f, options: f.options.map((o, k) => (k === i ? v : o)) });
  const addOption = () => setQForm((f) => f && f.options.length < OPTIONS_MAX ? { ...f, options: [...f.options, ""] } : f);
  const removeOption = (i: number) =>
    setQForm((f) => {
      if (!f || f.options.length <= OPTIONS_MIN) return f;
      const correctIndex = f.correctIndex === i ? 0 : f.correctIndex > i ? f.correctIndex - 1 : f.correctIndex;
      return { ...f, options: f.options.filter((_, k) => k !== i), correctIndex };
    });

  const saveQuestion = async () => {
    if (!qForm || !game) return;
    if (!qForm.stem.trim()) return toast("Vui lòng nhập nội dung câu hỏi.", "warning");
    if (qForm.options.some((o) => !o.trim())) return toast("Mọi đáp án đều phải có nội dung (xoá đáp án thừa).", "warning");
    const ok = await run(
      {
        action: "saveQuestion", id: qForm.id, gameId: game.id, stem: qForm.stem, options: qForm.options,
        correctIndex: qForm.correctIndex, position: qForm.position.trim() === "" ? null : qForm.position,
      },
      qForm.id ? "Đã lưu câu hỏi." : "Đã thêm câu hỏi.",
    );
    if (ok) setQForm(null);
  };

  const deleteQuestion = async (q: Question) => {
    if (!window.confirm(`Xoá câu hỏi này?\n\n${q.stem.slice(0, 120)}`)) return;
    await run({ action: "deleteQuestion", id: q.id }, "Đã xoá câu hỏi.");
  };

  /* ===== Lượt chơi / hỏi đáp ===== */
  const deletePlay = async (p: Play) => {
    const warn = p.status === "FINISHED" ? "Lượt đã hoàn thành sẽ bị xoá khỏi bảng xếp hạng." : "Người chơi sẽ được chơi lại từ đầu.";
    if (!window.confirm(`Xoá lượt chơi của ${p.name} (${p.phone})?\n\n${warn}`)) return;
    await run({ action: "deletePlay", id: p.id }, "Đã xoá lượt chơi.");
  };

  const deleteQna = async (x: Qna) => {
    if (!window.confirm(`Xoá câu hỏi của ${x.name}?`)) return;
    await run({ action: "deleteQna", id: x.id }, "Đã xoá câu hỏi của khán giả.");
  };

  const chooseText = (q: Question | undefined, choice: number | null) =>
    choice === null ? "Hết giờ / không chọn" : q?.options[choice] !== undefined ? `${letter(choice)}. ${q.options[choice]}` : "—";

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-stone-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Đang tải…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif-display text-xl font-black text-stone-900 sm:text-2xl">Minigame sự kiện</h1>
          <p className="mt-0.5 text-xs text-stone-500">Soạn câu hỏi, theo dõi kết quả trực tiếp, xuất Excel và xử lý lượt chơi kẹt</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {games.length > 0 ? (
            <Select value={code} onChange={(e) => setCode(e.target.value)} className="min-w-56" aria-label="Chọn minigame">
              {games.map((g) => <option key={g.id} value={g.code}>{g.title} ({g.code})</option>)}
            </Select>
          ) : null}
          <Button onClick={() => setGameForm({ ...EMPTY_GAME })}><Plus className="h-4 w-4" /> Tạo minigame</Button>
        </div>
      </div>

      {!detail || !game ? (
        <Card>
          <CardBody className="flex flex-col items-center py-16 text-center">
            <Gamepad2 className="h-10 w-10 text-stone-300" />
            <p className="mt-3 text-sm font-semibold text-stone-700">{games.length === 0 ? "Chưa có minigame nào" : "Đang tải minigame…"}</p>
            {games.length === 0 ? <p className="mt-1 text-xs text-stone-400">Bấm “Tạo minigame” để bắt đầu.</p> : null}
          </CardBody>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader
              title={<span className="flex items-center gap-2">{game.title} <Badge tone={EFFECTIVE_TONE[game.effectiveStatus]}>{EFFECTIVE_LABEL[game.effectiveStatus]}</Badge></span>}
              subtitle={`Mã ${game.code} · ${game.secondsPerQuestion}s/câu · ${game.pointsPerCorrect} điểm/câu đúng + thưởng tốc độ tối đa ${game.speedBonusMax} · bảng vàng ${game.leaderboardSize} dòng${game.opensAt ? ` · mở ${fmtVn(game.opensAt)}` : ""}${game.closesAt ? ` · đóng ${fmtVn(game.closesAt)}` : ""}${game.qnaOpensAt ? ` · nhận câu hỏi từ ${fmtVn(game.qnaOpensAt)}` : ""}${game.qnaClosesAt ? ` đến ${fmtVn(game.qnaClosesAt)}` : ""}`}
              action={
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setGameForm(gameToForm(game))}><Settings2 className="h-3.5 w-3.5" /> Cài đặt</Button>
                  {game.status !== "DRAFT" || game.questionCount > 0 ? (
                    <Button size="sm" variant={game.status === "OPEN" ? "danger" : "primary"} disabled={busy} onClick={() => toggleStatus(game)}>
                      {game.status === "OPEN" ? "Đóng minigame" : "Mở minigame"}
                    </Button>
                  ) : null}
                </div>
              }
            />
            <CardBody className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <StatCard label="Số câu hỏi" value={game.questionCount} icon={ListChecks} tone="blue" />
              <StatCard label="Người đã vào chơi" value={game.playCount} icon={Users} tone="amber" />
              <StatCard label="Đã hoàn thành" value={game.finishedCount} icon={CheckCircle2} tone="green" />
            </CardBody>
          </Card>

          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: "questions", label: "Câu hỏi", count: detail.questions.length },
              { value: "results", label: "Kết quả", count: detail.plays.length },
              { value: "qna", label: "Hỏi đáp", count: detail.qna.length },
            ]}
          />

          {tab === "questions" ? (
            <Card>
              <CardHeader
                title="Bộ câu hỏi"
                subtitle="Người chơi nhận câu theo thứ tự xáo ngẫu nhiên; đáp án đúng chỉ hiển thị ở khu quản trị."
                action={<Button size="sm" onClick={() => openQuestion()}><Plus className="h-3.5 w-3.5" /> Thêm câu hỏi</Button>}
              />
              {hasPlays ? (
                <div className="mx-5 mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  Minigame đã có {game.playCount} lượt chơi: sửa nội dung câu sẽ ảnh hưởng người đang chơi dở và không thể xoá câu hỏi (xoá hết lượt chơi trước nếu cần).
                </div>
              ) : null}
              <TableWrap>
                <THead>
                  <Th className="w-12">#</Th><Th>Câu hỏi và đáp án</Th><Th className="w-28 text-right">Thao tác</Th>
                </THead>
                <tbody>
                  {detail.questions.length === 0 ? <EmptyRow colSpan={3} message="Chưa có câu hỏi nào" /> : null}
                  {detail.questions.map((q, i) => (
                    <Tr key={q.id}>
                      <Td className="align-top font-semibold text-stone-500">{i + 1}</Td>
                      <Td className="whitespace-pre-wrap">
                        <p className="font-medium text-stone-900">{q.stem}</p>
                        <ul className="mt-1.5 space-y-0.5 text-[13px]">
                          {q.options.map((o, k) => (
                            <li key={k} className={k === q.correctIndex ? "flex items-center gap-1 font-semibold text-emerald-700" : "text-stone-600"}>
                              {k === q.correctIndex ? <Check className="h-3.5 w-3.5" /> : null}{letter(k)}. {o}
                            </li>
                          ))}
                        </ul>
                      </Td>
                      <Td className="text-right align-top">
                        <Button size="icon" variant="ghost" aria-label="Sửa câu hỏi" onClick={() => openQuestion(q)}><Pencil className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label="Xoá câu hỏi" disabled={busy} onClick={() => deleteQuestion(q)}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          ) : null}

          {tab === "results" ? (
            <Card>
              <CardHeader
                title={<span className="flex items-center gap-2"><Trophy className="h-4 w-4 text-amber-500" /> Kết quả và xếp hạng</span>}
                subtitle={`Tự làm mới mỗi ${REFRESH_MS / 1000} giây · gồm cả SĐT người chơi — chỉ dùng cho Ban Tổ chức`}
                action={
                  <a href={`${API}/${encodeURIComponent(game.code)}/xuat`}>
                    <Button size="sm" variant="outline" type="button"><Download className="h-3.5 w-3.5" /> Xuất Excel</Button>
                  </a>
                }
              />
              <TableWrap>
                <THead>
                  <Th>Hạng</Th><Th>Họ tên</Th><Th>Trường</Th><Th>SĐT</Th><Th>Đúng</Th><Th>Thời gian</Th>
                  <Th>Điểm</Th><Th>Rời màn hình</Th><Th>Trạng thái</Th><Th>Bắt đầu</Th><Th className="text-right">Thao tác</Th>
                </THead>
                <tbody>
                  {detail.plays.length === 0 ? <EmptyRow colSpan={11} message="Chưa có người chơi" /> : null}
                  {detail.plays.map((p) => (
                    <Tr key={p.id}>
                      <Td className="font-bold">{p.rank ?? "—"}</Td>
                      <Td className="font-medium text-stone-900">{p.name}</Td>
                      <Td>{p.school}</Td>
                      <Td className="whitespace-nowrap">{p.phone}</Td>
                      <Td>{p.correctCount}/{p.total}</Td>
                      <Td>{fmtSeconds(p.durationMs)}</Td>
                      <Td className="font-semibold">{p.score}</Td>
                      <Td>{p.awayCount > 0 ? <Badge tone={p.awayCount >= 3 ? "red" : "yellow"}>{p.awayCount} lần</Badge> : "—"}</Td>
                      <Td>{p.status === "FINISHED" ? <Badge tone="green">Hoàn thành</Badge> : <Badge tone="blue">Câu {p.currentIndex + 1}/{p.total}</Badge>}</Td>
                      <Td className="whitespace-nowrap text-xs">{formatDateTime(p.startedAt)}</Td>
                      <Td className="whitespace-nowrap text-right">
                        <Button size="icon" variant="ghost" aria-label="Xem chi tiết đáp án" onClick={() => setViewPlay(p)}><Eye className="h-4 w-4" /></Button>
                        <Button size="icon" variant="ghost" aria-label="Xoá lượt chơi" disabled={busy} onClick={() => deletePlay(p)}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </TableWrap>
            </Card>
          ) : null}

          {tab === "qna" ? (
            <Card>
              <CardHeader title={<span className="flex items-center gap-2"><MessageCircleQuestion className="h-4 w-4 text-sky-600" /> Hỏi đáp từ khán giả</span>} subtitle="Câu hỏi gửi từ trang minigame — mới nhất ở trên" />
              <CardBody className="space-y-3">
                {detail.qna.length === 0 ? <p className="py-6 text-center text-sm text-stone-400">Chưa có câu hỏi nào</p> : null}
                {detail.qna.map((x) => (
                  <div key={x.id} className="flex items-start justify-between gap-3 rounded-xl border border-stone-100 bg-stone-50/60 p-3">
                    <div className="min-w-0">
                      <p className="text-xs text-stone-500"><span className="font-semibold text-stone-800">{x.name}</span> · {x.school} · {formatDateTime(x.createdAt)}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-sm text-stone-800">{x.content}</p>
                    </div>
                    <Button size="icon" variant="ghost" aria-label="Xoá" disabled={busy} onClick={() => deleteQna(x)}><Trash2 className="h-4 w-4 text-red-600" /></Button>
                  </div>
                ))}
              </CardBody>
            </Card>
          ) : null}
        </>
      )}

      {/* Tạo / sửa minigame */}
      <Modal
        open={!!gameForm}
        onClose={() => setGameForm(null)}
        title={gameForm?.id ? "Cài đặt minigame" : "Tạo minigame"}
        footer={<><Button variant="secondary" onClick={() => setGameForm(null)}>Huỷ</Button><Button disabled={busy} onClick={saveGame}>{busy ? "Đang lưu…" : "Lưu"}</Button></>}
      >
        {gameForm ? (
          <div className="space-y-3">
            <Field label="Mã minigame" required hint={gameForm.id ? "Không đổi mã sau khi tạo — trang minigame công khai đang gọi theo mã này." : "Chữ thường, số, dấu gạch ngang (vd. uav-2026). Mã “quan-tri” là mã dành riêng."}>
              <Input value={gameForm.code} disabled={!!gameForm.id} onChange={(e) => setGameForm({ ...gameForm, code: e.target.value })} />
            </Field>
            <Field label="Tên minigame" required>
              <Input value={gameForm.title} maxLength={255} onChange={(e) => setGameForm({ ...gameForm, title: e.target.value })} />
            </Field>
            <Field label="Trạng thái" hint="Nháp: ẩn với khách. Đang mở: nhận người chơi. Đã đóng: chỉ xem bảng vàng.">
              <Select value={gameForm.status} onChange={(e) => setGameForm({ ...gameForm, status: e.target.value as GameStatus })}>
                {(Object.keys(STATUS_LABEL) as GameStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mở lúc (giờ Việt Nam)" hint="Để trống = mở/đóng thủ công bằng trạng thái. Chỉ có tác dụng khi trạng thái là “Đang mở”.">
                <Input type="datetime-local" value={gameForm.opensAt} onChange={(e) => setGameForm({ ...gameForm, opensAt: e.target.value })} />
              </Field>
              <Field label="Đóng lúc (giờ Việt Nam)" hint="Để trống = không tự đóng; quá giờ này trang công khai báo “đã kết thúc”.">
                <Input type="datetime-local" value={gameForm.closesAt} onChange={(e) => setGameForm({ ...gameForm, closesAt: e.target.value })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nhận câu hỏi từ (giờ Việt Nam)" hint="Lịch cửa gửi câu hỏi tọa đàm trên trang minigame, chạy riêng với lịch chơi. Để trống = luôn nhận.">
                <Input type="datetime-local" value={gameForm.qnaOpensAt} onChange={(e) => setGameForm({ ...gameForm, qnaOpensAt: e.target.value })} />
              </Field>
              <Field label="Hết nhận câu hỏi (giờ Việt Nam)" hint="Quá giờ này trang công khai chặn gửi câu hỏi mới (đã gửi thì vẫn giữ).">
                <Input type="datetime-local" value={gameForm.qnaClosesAt} onChange={(e) => setGameForm({ ...gameForm, qnaClosesAt: e.target.value })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Giây mỗi câu" hint="5–300"><Input type="number" min={5} max={300} value={gameForm.secondsPerQuestion} onChange={(e) => setGameForm({ ...gameForm, secondsPerQuestion: e.target.value })} /></Field>
              <Field label="Điểm mỗi câu đúng" hint="0–10000"><Input type="number" min={0} max={10000} value={gameForm.pointsPerCorrect} onChange={(e) => setGameForm({ ...gameForm, pointsPerCorrect: e.target.value })} /></Field>
              <Field label="Thưởng tốc độ tối đa" hint="0–10000"><Input type="number" min={0} max={10000} value={gameForm.speedBonusMax} onChange={(e) => setGameForm({ ...gameForm, speedBonusMax: e.target.value })} /></Field>
              <Field label="Số dòng bảng vàng" hint="1–200"><Input type="number" min={1} max={200} value={gameForm.leaderboardSize} onChange={(e) => setGameForm({ ...gameForm, leaderboardSize: e.target.value })} /></Field>
            </div>
            {gameForm.id && hasPlays ? (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">Đã có người chơi — đổi thời gian / điểm sẽ áp dụng cho cả người đang chơi dở và làm điểm không đồng nhất giữa các lượt.</p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Thêm / sửa câu hỏi */}
      <Modal
        open={!!qForm}
        onClose={() => setQForm(null)}
        wide
        title={qForm?.id ? "Sửa câu hỏi" : "Thêm câu hỏi"}
        footer={<><Button variant="secondary" onClick={() => setQForm(null)}>Huỷ</Button><Button disabled={busy} onClick={saveQuestion}>{busy ? "Đang lưu…" : "Lưu câu hỏi"}</Button></>}
      >
        {qForm ? (
          <div className="space-y-3">
            <Field label="Nội dung câu hỏi" required>
              <Textarea value={qForm.stem} maxLength={2000} onChange={(e) => setQForm({ ...qForm, stem: e.target.value })} />
            </Field>
            <Field label="Các đáp án" required hint={`Chọn nút tròn ở đáp án đúng. Từ ${OPTIONS_MIN} đến ${OPTIONS_MAX} đáp án.`}>
              <div className="space-y-2">
                {qForm.options.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correct"
                      checked={qForm.correctIndex === i}
                      onChange={() => setQForm({ ...qForm, correctIndex: i })}
                      aria-label={`Đáp án ${letter(i)} là đáp án đúng`}
                      className="h-4 w-4 accent-emerald-600"
                    />
                    <span className="w-5 text-sm font-semibold text-stone-500">{letter(i)}</span>
                    <Input value={o} maxLength={500} onChange={(e) => setOption(i, e.target.value)} />
                    <Button size="icon" variant="ghost" aria-label="Xoá đáp án" disabled={qForm.options.length <= OPTIONS_MIN} onClick={() => removeOption(i)}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                {qForm.options.length < OPTIONS_MAX ? (
                  <Button size="sm" variant="secondary" type="button" onClick={addOption}><Plus className="h-3.5 w-3.5" /> Thêm đáp án</Button>
                ) : null}
              </div>
            </Field>
            <Field label="Thứ tự (tuỳ chọn)" hint="Để trống: tự xếp cuối danh sách. Chỉ để sắp xếp ở khu quản trị — người chơi nhận câu theo thứ tự xáo ngẫu nhiên.">
              <Input type="number" min={0} value={qForm.position} onChange={(e) => setQForm({ ...qForm, position: e.target.value })} className="max-w-32" />
            </Field>
          </div>
        ) : null}
      </Modal>

      {/* Chi tiết đáp án của 1 lượt chơi */}
      <Modal open={!!viewPlay} onClose={() => setViewPlay(null)} wide title={viewPlay ? `Chi tiết đáp án — ${viewPlay.name}` : ""}>
        {viewPlay ? (
          <div className="space-y-3">
            <p className="text-xs text-stone-500">
              {viewPlay.school} · {viewPlay.phone} · Đúng {viewPlay.correctCount}/{viewPlay.total} · {viewPlay.score} điểm · {fmtSeconds(viewPlay.durationMs)} · rời màn hình {viewPlay.awayCount} lần
            </p>
            <TableWrap>
              <THead><Th>Lượt</Th><Th>Câu</Th><Th>Đã chọn</Th><Th>Kết quả</Th><Th>Giây còn</Th><Th>Điểm</Th></THead>
              <tbody>
                {viewPlay.answers.length === 0 ? <EmptyRow colSpan={6} message="Chưa trả lời câu nào" /> : null}
                {viewPlay.answers.map((a, i) => {
                  const q = detail?.questions.find((x) => x.id === a.questionId);
                  return (
                    <Tr key={i}>
                      <Td>{i + 1}</Td>
                      <Td className="max-w-xs">{q ? `Câu ${questionNo.get(q.id)}: ${q.stem.slice(0, 80)}` : "(câu đã bị xoá)"}</Td>
                      <Td className="max-w-xs">{chooseText(q, a.choice)}</Td>
                      <Td>{a.correct ? <Badge tone="green">Đúng</Badge> : <Badge tone="red">Sai</Badge>}</Td>
                      <Td>{a.secLeft}</Td>
                      <Td className="font-semibold">{a.gained}</Td>
                    </Tr>
                  );
                })}
              </tbody>
            </TableWrap>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
