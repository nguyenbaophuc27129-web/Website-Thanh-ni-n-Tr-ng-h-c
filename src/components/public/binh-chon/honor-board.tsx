"use client";

/**
 * HonorBoard — "Bảng gương theo danh hiệu" thay ô trống đồng (góp ý chị Ngọc Anh):
 * 3 khối theo danh hiệu — thứ tự cấp TW → cấp tỉnh → cấp trường (chỉ đạo 01/12/2026,
 * người xem thấy nhóm cao nhất trước, không phải lướt hết trang mới tới nhóm TW).
 * Mỗi khối top 5 theo số phiếu, trình bày BỤC PODIUM: hạng 1-2-3 đứng trên bục,
 * hạng 4-5 xếp hàng ngay dưới. Mũi tên ở đáy khối bấm được → nhảy tới bảng
 * dự thi đầy đủ của hạng mục tương ứng phía dưới trang (anchor id).
 * Dữ liệu: GET /api/binh-chon?withBoard=1 → topByHonor.
 */

import { motion } from "framer-motion";
import { Medal, Users, ArrowRight } from "lucide-react";
import Link from "next/link";
import type { BinhChonStory } from "@/types";
import { CARD_GRADIENT, HONOR_LEVEL_SHORT } from "./palette";
import { cn } from "@/lib/utils";

const GROUPS: {
  key: "TRUONG" | "TINH" | "TW_DE_CU";
  title: string;
  hint: string;
  anchor: string;
}[] = [
  { key: "TW_DE_CU", title: "Gương đề cử đạt danh hiệu cấp Trung ương", hint: "Được đơn vị đề cử xét danh hiệu cấp Trung ương", anchor: "#hang-muc-tw-de-cu" },
  { key: "TINH", title: "Gương đạt danh hiệu cấp tỉnh", hint: "Học sinh đã đạt danh hiệu 3 tốt cấp tỉnh / thành phố", anchor: "#hang-muc-tinh" },
  { key: "TRUONG", title: "Gương đạt danh hiệu cấp trường", hint: "Học sinh đã đạt danh hiệu 3 tốt cấp trường", anchor: "#hang-muc-truong" },
];

const MEDAL_STYLE = [
  "bg-gradient-to-br from-yellow-300 via-amber-400 to-amber-600 text-amber-950 shadow-[0_0_12px_rgba(245,158,11,0.6)]",
  "bg-gradient-to-br from-slate-100 via-slate-200 to-slate-400 text-slate-800",
  "bg-gradient-to-br from-amber-600 via-orange-500 to-amber-800 text-white",
];

function RankMedal({ rank }: { rank: number }) {
  if (rank > 3) {
    return (
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#F26522]/10 text-[10px] font-black text-[#C4161C]">
        {rank}
      </span>
    );
  }
  return (
    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-black shadow-sm", MEDAL_STYLE[rank - 1])}>
      {rank}
    </span>
  );
}

/** Ảnh vuông của gương trên bục podium */
function PodiumPhoto({ story }: { story: BinhChonStory }) {
  return (
    <span className="block h-[58px] w-[58px] overflow-hidden rounded-xl border-2 border-[#F26522]/30 bg-[#FFF6EE] shadow-sm">
      {story.photoThumbDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={story.photoThumbDataUrl}
          alt={story.studentName}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FFF1E4] to-[#FFE3CC] text-lg font-black text-[#F26522]/70">
          {(story.studentName || "?").charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  );
}

export function HonorBoard({
  topByHonor,
  onOpen,
}: {
  topByHonor?: Partial<Record<"TRUONG" | "TINH" | "TW_DE_CU", BinhChonStory[]>>;
  onOpen?: (s: BinhChonStory) => void;
}) {
  const hasAny = GROUPS.some((g) => (topByHonor?.[g.key]?.length ?? 0) > 0);
  if (!hasAny) return null;

  return (
    <section className="relative z-10 mx-auto max-w-6xl px-4 py-10">
      <div className="mb-6 text-center">
        <p className="inline-flex items-center gap-1.5 rounded-full border border-[#F26522]/30 bg-[#FFF1E4] px-3.5 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#C4161C]">
          <Users className="h-3.5 w-3.5" /> Bảng gương theo danh hiệu
        </p>
        <h2 className="mt-2 font-serif-display text-2xl sm:text-4xl font-black text-[#C4161C]">
          Những gương mặt đang được tiếp lửa
        </h2>
        <p className="mt-1.5 text-xs sm:text-sm text-[#7A4A33]">
          Top 5 bài dự thi nhận nhiều phiếu bình chọn nhất theo từng nhóm danh hiệu — bấm mũi tên để xem bảng dự thi đầy đủ
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {GROUPS.map((g, gi) => {
          const list = topByHonor?.[g.key] ?? [];
          const podium = list.slice(0, 3);
          const rest = list.slice(3);
          return (
            <motion.div
              key={g.key}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: gi * 0.08 }}
              className="relative overflow-hidden rounded-3xl border border-[#F26522]/25 bg-white shadow-[0_10px_35px_rgba(193,73,26,0.10)]"
            >
              {/* Dải cam đầu khối */}
              <div className="px-5 pt-4 pb-3" style={{ background: CARD_GRADIENT }}>
                <h3 className="text-sm sm:text-[15px] font-black uppercase leading-snug text-white drop-shadow-sm">
                  {g.title}
                </h3>
                <p className="mt-0.5 text-[10.5px] font-medium text-white/85">{g.hint}</p>
              </div>

              <div className="p-3.5">
                {list.length === 0 ? (
                  <p className="px-2 py-8 text-center text-xs text-stone-400">Chưa có bài dự thi trong nhóm này</p>
                ) : (
                  <>
                    {/* ═══ BỤC PODIUM — hạng 1-2-3 đứng trên bục ═══ */}
                    <div className="grid grid-cols-3 items-end gap-1.5 pb-2">
                      {/* Thứ tự trên bục: nhì — nhất — ba */}
                      {[podium[1], podium[0], podium[2]].map((s, slot) => {
                        if (!s) return <div key={slot} />;
                        const rank = slot === 1 ? 1 : slot === 0 ? 2 : 3;
                        const isFirst = rank === 1;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => onOpen?.(s)}
                            title={`#${rank} — ${s.studentName}`}
                            className={cn(
                              "group flex w-full flex-col items-center gap-1 rounded-2xl border px-1.5 pb-2 pt-2 text-center transition-all",
                              isFirst
                                ? "border-[#F26522]/45 bg-gradient-to-b from-[#FFF6EE] to-[#FFE9D6] shadow-[0_8px_20px_rgba(242,101,34,0.18)]"
                                : "border-[#F26522]/20 bg-[#FFFDF9] hover:border-[#F26522]/35"
                            )}
                          >
                            <span className="relative -mt-6">
                              <PodiumPhoto story={s} />
                              <span className={cn("absolute -bottom-1.5 left-1/2 -translate-x-1/2", MEDAL_STYLE[rank - 1], "flex h-6 w-6 items-center justify-center rounded-full border-2 border-white text-[10px] font-black shadow-md")}>
                                {rank}
                              </span>
                            </span>
                            <span className={cn("mt-2 block w-full truncate text-[11.5px] font-bold", isFirst ? "text-[#C4161C]" : "text-[#3D1A0E]")}>
                              {s.studentName}
                            </span>
                            <span className="text-[10px] font-black tabular-nums text-[#F26522]">
                              {s.voteCount} <span className="font-semibold text-stone-400">phiếu</span>
                            </span>
                            {/* Thân bục — nhất cao nhất */}
                            <span
                              aria-hidden
                              className={cn(
                                "mt-0.5 block w-full rounded-t-md",
                                isFirst ? "h-3.5 bg-gradient-to-b from-[#F26522] to-[#C4161C]" : rank === 2 ? "h-2 bg-[#F26522]/55" : "h-1.5 bg-[#C4161C]/35"
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>

                    {/* ═══ Hạng 4-5 xếp hàng ngay dưới bục ═══ */}
                    {rest.length > 0 ? (
                      <ol className="mt-1.5 space-y-1.5 border-t border-dashed border-[#F26522]/25 pt-2">
                        {rest.map((s, i) => (
                          <li key={s.id}>
                            <button
                              type="button"
                              onClick={() => onOpen?.(s)}
                              className="group flex w-full items-center gap-2.5 rounded-2xl border border-transparent px-2.5 py-2 text-left transition-all hover:border-[#F26522]/30 hover:bg-[#FFF6EE]"
                            >
                              <RankMedal rank={i + 4} />
                              <span className="h-[54px] w-[43px] shrink-0 overflow-hidden rounded-lg border border-[#F26522]/25 bg-[#FFF6EE] shadow-2xs">
                                {s.photoThumbDataUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={s.photoThumbDataUrl}
                                    alt={s.studentName}
                                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                    loading="lazy"
                                  />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#FFF1E4] to-[#FFE3CC] text-sm font-black text-[#F26522]/70">
                                    {(s.studentName || "?").charAt(0).toUpperCase()}
                                  </span>
                                )}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13px] font-bold text-[#3D1A0E] group-hover:text-[#C4161C]">
                                  {s.studentName}
                                </span>
                                <span className="block truncate text-[10.5px] text-stone-500">
                                  {s.position ? `${s.position} · ` : ""}
                                  {s.className ? `${s.className} · ` : ""}
                                  {s.orgDisplayName || s.schoolName}
                                </span>
                              </span>
                              <span className="flex shrink-0 flex-col items-end">
                                <span className="text-[13px] font-black tabular-nums text-[#F26522]">{s.voteCount}</span>
                                <span className="text-[9px] font-bold uppercase text-stone-400">phiếu</span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </>
                )}
              </div>

              {/* Chip danh hiệu + mũi tên BẤM ĐƯỢC → nhảy xuống bảng dự thi đầy đủ của hạng mục */}
              <div className="border-t border-[#F26522]/15 px-5 py-2.5">
                <Link
                  href={g.anchor}
                  title={`Xem bảng dự thi đầy đủ — ${HONOR_LEVEL_SHORT[g.key]}`}
                  className="group/link flex items-center justify-between rounded-lg text-[10px] font-bold uppercase tracking-wider text-[#C4161C] transition-colors hover:text-[#F26522]"
                >
                  <span className="inline-flex items-center gap-1">
                    <Medal className="h-3 w-3" /> {HONOR_LEVEL_SHORT[g.key]}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    Xem bảng dự thi
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover/link:translate-x-0.5" />
                  </span>
                </Link>
              </div>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
