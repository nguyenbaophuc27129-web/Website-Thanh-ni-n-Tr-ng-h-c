"use client";

/**
 * Cổng bình chọn "Hành trình 3 tốt" — tông cam "Rực rỡ tuổi học sinh":
 * 1. HERO gradient cam #F26522→#C4161C, chữ hiệu "HÀNH TRÌNH 3 TỐT" (không nhắc đơn vị chủ quản).
 * 2. HonorBoard — 3 khối gương theo danh hiệu (cấp trường / cấp tỉnh / đề cử cấp TW).
 * 3. BentoGrid: 3 trụ cột tiêu chí + countdown + thống kê + ý nghĩa minigame.
 * 4. Bảng vàng: 3 HẠNG MỤC BÌNH CHỌN TÁCH BIỆT (mỗi hạng mục 1 bảng + phân trang riêng).
 * 5. Bình chọn theo chỉ đạo lãnh đạo 09/11/2026: không cần đăng ký đoàn viên —
 *    xác thực Gmail qua Google; 1 Gmail bình chọn 1 lần cho mỗi gương,
 *    phiếu trùng lặp bị hệ thống tự lọc thành KHÔNG HỢP LỆ.
 * 6. Section "Ý nghĩa danh hiệu" + quy trình xét chọn cấp TW (link web xét chọn của TW).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Swiper, SwiperSlide } from "swiper/react";
import { FreeMode } from "swiper/modules";
import type { Swiper as SwiperClass } from "swiper";
import "swiper/css";
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Sparkles,
  Award,
  AlertTriangle,
  Loader2,
  Undo2,
  Flame,
  Search,
  Check,
  Medal,
  ScrollText,
  ExternalLink,
  ShieldCheck,
  Clock3,
  MailCheck,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { fetchStories, voteStory, withdrawStory, type BinhChonStats } from "@/lib/binh-chon";
import type { BinhChonStory, VoteCampaign } from "@/types";
import { CdttbCard } from "@/components/public/binh-chon/cdttb-card";
import { BentoGrid } from "@/components/public/binh-chon/bento-grid";
import { HonorBoard } from "@/components/public/binh-chon/honor-board";
import { GoldenDust, GoldenThread, RadialHUDCountdown } from "@/components/public/binh-chon/dong-son";
import { SubmitModal } from "@/components/public/binh-chon/submit-modal";
import {
  StoryContent,
  GoldenAchievementColumn,
  parseStoryAndAchievements,
  parseAchievementsText,
} from "@/components/public/binh-chon/story-content";
import { HONOR_LEVEL_LABEL } from "@/components/public/binh-chon/palette";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/utils";

const HONOR_GROUPS = ["TRUONG", "TINH", "TW_DE_CU"] as const;
type HonorKey = (typeof HONOR_GROUPS)[number];

/** 3 hạng mục bình chọn tách biệt — wording theo chỉ đạo lãnh đạo (không trộn để "đánh nhau")
 *  Thứ tự TW → Tỉnh → Trường (chỉ đạo 01/12/2026): nhóm cao nhất lên trước, id anchor để
 *  mũi tên ở HonorBoard bấm xuống đúng bảng. */
const HONOR_CATEGORIES: { key: HonorKey; chip: string; title: string; hint: string; anchorId: string }[] = [
  { key: "TW_DE_CU", chip: "Hạng mục 1", title: "Gương đề cử đạt danh hiệu cấp TW", hint: "Hồ sơ được đơn vị đề cử xét danh hiệu cấp Trung ương (chưa xét xong)", anchorId: "hang-muc-tw-de-cu" },
  { key: "TINH", chip: "Hạng mục 2", title: "Gương đạt danh hiệu cấp tỉnh", hint: "Học sinh đã đạt danh hiệu 3 tốt do tỉnh, thành đoàn công nhận", anchorId: "hang-muc-tinh" },
  { key: "TRUONG", chip: "Hạng mục 3", title: "Gương đạt danh hiệu cấp trường", hint: "Học sinh đã đạt danh hiệu 3 tốt do trường công nhận", anchorId: "hang-muc-truong" },
];

/** Client ID Google Identity Services (env NEXT_PUBLIC_GOOGLE_CLIENT_ID) */
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

interface GoogleIdNs {
  accounts: {
    id: {
      initialize: (c: { client_id: string; callback: (r: { credential: string }) => void }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
      /** Huỷ ghi nhớ tài khoản Google đã chọn lần trước → bảng chọn tài khoản luôn hiện ra (đổi Gmail được) */
      disableAutoSelect?: () => void;
    };
  };
}

/** Đọc email từ payload của ID token Google (không cần thư viện) */
function decodeGoogleEmail(credential: string): string {
  try {
    const payload = credential.split(".")[1];
    const json = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof json.email === "string" ? json.email : "";
  } catch {
    return "";
  }
}

/** Thông tin xét chọn danh hiệu cấp TW — từ công văn CV/TWĐTN-CTTTN 10/2026 */
const TW_SELECTION = {
  url: "https://khenthuong.doanthanhnien.vn/login",
  deadline: "31/10/2026",
  confirmDeadline: "10/11/2026",
  steps: [
    "Học sinh nộp hồ sơ trên hệ thống xét chọn khen thưởng của TW Đoàn (10/10 – 31/10/2026)",
    "Tỉnh, thành đoàn xác nhận, xét chọn hồ sơ hợp lệ trước 10/11/2026",
    "Ban Công tác Thanh thiếu nhi rà soát hồ sơ trình Hội đồng xét chọn cấp TW",
    "Hội đồng xét chọn cấp TW xét, đề xuất Ban Bí thư TW Đoàn trao danh hiệu",
  ],
};

interface HonorBucket {
  stories: BinhChonStory[];
  page: number;
  total: number;
  totalPages: number;
}

export default function BinhChonHs3tPage() {
  const { session } = useAuth();
  const { toast } = useToast();
  const router = useRouter();

  const [campaign, setCampaign] = useState<VoteCampaign | null>(null);
  const [stats, setStats] = useState<BinhChonStats>({ approvedStories: 0, totalVotes: 0 });
  const [stories, setStories] = useState<BinhChonStory[]>([]); // page 1 global sort hot — carousel
  const [topByHonor, setTopByHonor] = useState<Partial<Record<HonorKey, BinhChonStory[]>>>({});
  const [perHonor, setPerHonor] = useState<Record<HonorKey, HonorBucket>>({
    TRUONG: { stories: [], page: 1, total: 0, totalPages: 1 },
    TINH: { stories: [], page: 1, total: 0, totalPages: 1 },
    TW_DE_CU: { stories: [], page: 1, total: 0, totalPages: 1 },
  });
  const [honorPages, setHonorPages] = useState<Record<HonorKey, number>>({ TRUONG: 1, TINH: 1, TW_DE_CU: 1 });
  const [myVotedStoryIds, setMyVotedStoryIds] = useState<number[]>([]);
  const [myStory, setMyStory] = useState<BinhChonStory | null>(null);
  const [sort, setSort] = useState<"hot" | "new">("hot");
  const [q, setQ] = useState("");
  const [qDeb, setQDeb] = useState("");
  const [provinceId, setProvinceId] = useState<number | null>(null);
  const [provinces, setProvinces] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [detail, setDetail] = useState<BinhChonStory | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cd, setCd] = useState<{
    days: number;
    hours: number;
    minutes: number;
    seconds: number;
    ended: boolean;
  }>({ days: 0, hours: 0, minutes: 0, seconds: 0, ended: true });
  const [topPage, setTopPage] = useState(1);
  const [withdrawing, setWithdrawing] = useState(false);
  /** Các bài đang gửi phiếu lên server — khoá nút NGAY khi bấm, chặn bấm trùng */
  const [votingIds, setVotingIds] = useState<number[]>([]);
  /** Lightbox phóng to ảnh hồ sơ (chính + bộ sưu tập) kèm chú thích của ảnh (góp ý 01/12/2026) */
  const [photoLightbox, setPhotoLightbox] = useState<{ dataUrl: string; caption?: string; alt: string } | null>(null);
  /** Nguồn định danh phiếu của tôi: "account" (TK đăng nhập — khoá 1 TK/1 phiếu) | "gmail" (khách — cho đổi Gmail bầu tiếp) */
  const [voteKind, setVoteKind] = useState<"account" | "gmail" | null>(null);

  // ═══ Xác thực Gmail (Google Identity Services) ═══
  const credRef = useRef("");
  const [googleEmail, setGoogleEmail] = useState("");
  const [gAuthOpen, setGAuthOpen] = useState(false);
  const gBtnRef = useRef<HTMLDivElement | null>(null);
  const pendingVoteRef = useRef<BinhChonStory | null>(null);
  /** true = sau khi xác thực Gmail xong thì mở modal gửi bài (không phải bỏ phiếu) */
  const pendingSubmitRef = useRef(false);

  /** Gửi bài: đăng nhập TK Đoàn viên HOẶC xác thực Gmail là đủ — không bắt đăng nhập */
  const openSubmitFlow = () => {
    if (!session && !credRef.current) {
      if (!GOOGLE_CLIENT_ID) {
        toast("Chưa cấu hình xác thực Gmail — liên hệ Ban Tổ chức.", "warning");
        return;
      }
      pendingSubmitRef.current = true;
      setGAuthOpen(true);
      return;
    }
    setSubmitOpen(true);
  };

  const swiperRef = useRef<SwiperClass | null>(null);
  const [perView, setPerView] = useState(4);
  const ended = cd.ended || campaign?.status === "ENDED" || campaign?.status === "DRAFT";

  const isVoted = useCallback((id: number) => myVotedStoryIds.includes(id), [myVotedStoryIds]);

  // Debounce search 350ms
  useEffect(() => {
    const t = setTimeout(() => setQDeb(q), 350);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    // Nền: chiến dịch + thống kê + bảng gương + carousel (luôn sort hot page 1)
    const base = await fetchStories({ page: 1, sort: "hot", withBoard: true });
    if (base.ok) {
      setCampaign(base.campaign ?? null);
      setStats(base.stats ?? { approvedStories: 0, totalVotes: 0 });
      setStories(base.stories ?? []);
      setTopByHonor(base.topByHonor ?? {});
      setMyVotedStoryIds(base.myVotedStoryIds ?? []);
      setVoteKind(base.voteIdentityKind ?? null);
      setMyStory(base.myStory ?? null);
    }
    // 3 hạng mục tách biệt — mỗi bảng có phân trang riêng
    const results = await Promise.all(
      HONOR_GROUPS.map((h) =>
        fetchStories({ honorLevel: h, page: honorPages[h], q: qDeb, provinceId, sort })
      )
    );
    setPerHonor((prev) => {
      const next = { ...prev };
      HONOR_GROUPS.forEach((h, i) => {
        const r = results[i];
        next[h] = {
          stories: r.stories ?? [],
          page: r.page ?? honorPages[h],
          total: r.total ?? 0,
          totalPages: r.totalPages ?? 1,
        };
      });
      return next;
    });
    setLoading(false);
  }, [honorPages, qDeb, provinceId, sort]);

  useEffect(() => {
    void load();
  }, [load]);

  // Danh sách tỉnh (org_units cấp 2)
  useEffect(() => {
    fetch("/api/org-units")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok) {
          setProvinces(
            (d.units as { id: number; name: string; orgLevel: number }[])
              .filter((u) => u.orgLevel === 2)
              .map((u) => ({ id: u.id, name: u.name.replace(/^Đoàn TNCS Hồ Chí Minh /, "") }))
          );
        }
      })
      .catch(() => undefined);
  }, []);

  // Đếm ngược chính xác từng giây
  useEffect(() => {
    const tick = () => {
      if (!campaign?.endsAt) {
        setCd({ days: 0, hours: 0, minutes: 0, seconds: 0, ended: true });
        return;
      }
      const diff = new Date(campaign.endsAt).getTime() - Date.now();
      if (isNaN(diff) || diff <= 0) {
        setCd({ days: 0, hours: 0, minutes: 0, seconds: 0, ended: true });
        return;
      }
      const totalSecs = Math.floor(diff / 1000);
      const days = Math.floor(totalSecs / 86400);
      const hours = Math.floor((totalSecs % 86400) / 3600);
      const minutes = Math.floor((totalSecs % 3600) / 60);
      const seconds = totalSecs % 60;
      setCd({ days, hours, minutes, seconds, ended: false });
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [campaign?.endsAt]);

  // Responsive per-view Swiper
  useEffect(() => {
    const calc = () => {
      const w = window.innerWidth;
      setPerView(w < 640 ? 1 : w < 768 ? 2 : w < 1024 ? 3 : 4);
    };
    calc();
    window.addEventListener("resize", calc);
    return () => window.removeEventListener("resize", calc);
  }, []);

  const topStories = stories.slice(0, 12);
  const topTotalPages = Math.max(1, Math.ceil(topStories.length / perView));

  /** Cập nhật số phiếu của 1 bài trong mọi danh sách đang render */
  const patchCounts = (storyId: number, newCount: number) => {
    setStories((list) => list.map((x) => (x.id === storyId ? { ...x, voteCount: newCount } : x)));
    setPerHonor((prev) => {
      const next = { ...prev };
      for (const h of HONOR_GROUPS) {
        next[h] = { ...next[h], stories: next[h].stories.map((x) => (x.id === storyId ? { ...x, voteCount: newCount } : x)) };
      }
      return next;
    });
  };

  const doVote = useCallback(
    async (s: BinhChonStory) => {
      // Khoá nút + spinner NGAY khi bấm — hết cảnh bấm nhiều lần không thấy phản hồi
      setVotingIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
      try {
        const res = await voteStory(s.id, session ? undefined : credRef.current || undefined);
        if (!res.ok) {
          if (res.needAuth && !session && GOOGLE_CLIENT_ID) {
            pendingVoteRef.current = s;
            setGAuthOpen(true);
            return;
          }
          toast(res.error ?? "Không bình chọn được — thử lại.", "warning");
          return;
        }
        setMyVotedStoryIds((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));
        if (typeof res.newCount === "number") patchCounts(s.id, res.newCount);
        if (res.invalid) {
          toast(res.message ?? "Phiếu trùng lặp đã bị lọc thành không hợp lệ.", "warning");
        } else {
          toast("Đã tiếp lửa vinh quang thành công!", "success");
        }
      } finally {
        setVotingIds((prev) => prev.filter((x) => x !== s.id));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session]
  );

  const handleVote = (s: BinhChonStory) => {
    if (ended) return;
    if (votingIds.includes(s.id)) return; // phiếu đang gửi — bỏ qua click thừa
    if (isVoted(s.id)) {
      // Phiếu theo TK đăng nhập: 1 TK/1 phiếu — khoá.
      // Phiếu theo Gmail khách: cho xác thực Gmail KHÁC để bình chọn tiếp (server tự lọc phiếu trùng).
      if (voteKind === "account" || !GOOGLE_CLIENT_ID) return;
      pendingVoteRef.current = s;
      setGAuthOpen(true);
      return;
    }
    if (!session && !credRef.current) {
      if (!GOOGLE_CLIENT_ID) {
        toast("Cần đăng nhập để bình chọn", "info");
        router.push("/dang-nhap");
        return;
      }
      pendingVoteRef.current = s;
      setGAuthOpen(true);
      return;
    }
    void doVote(s);
  };

  // Render nút Google khi mở modal xác thực
  useEffect(() => {
    if (!gAuthOpen || !GOOGLE_CLIENT_ID) return;
    let cancelled = false;
    const boot = () => {
      if (cancelled) return;
      const g = (window as unknown as { google?: GoogleIdNs }).google;
      if (!g || !gBtnRef.current) return;
      g.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (r) => {
          credRef.current = r.credential;
          setGoogleEmail(decodeGoogleEmail(r.credential));
          setGAuthOpen(false);
          if (pendingSubmitRef.current) {
            pendingSubmitRef.current = false;
            setSubmitOpen(true);
            return;
          }
          const pending = pendingVoteRef.current;
          pendingVoteRef.current = null;
          if (pending) void doVote(pending);
        },
      });
      // Không tự dùng lại Gmail đã chọn lần trước — luôn hiện bảng chọn tài khoản để đổi Gmail
      g.accounts.id.disableAutoSelect?.();
      g.accounts.id.renderButton(gBtnRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: "signin_with",
        shape: "pill",
        logo_alignment: "left",
        locale: "vi",
      });
    };
    const existing = document.getElementById("gsi-script");
    if (!existing) {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.id = "gsi-script";
      script.onload = boot;
      document.head.appendChild(script);
    } else {
      boot();
    }
    return () => {
      cancelled = true;
    };
  }, [gAuthOpen, doVote]);

  const handleWithdraw = async () => {
    if (!myStory || (myStory.status !== "PENDING" && myStory.status !== "REJECTED")) return;
    const msg =
      myStory.status === "PENDING"
        ? "Hủy bài đang chờ duyệt? Sau khi hủy bạn có thể đăng lại bằng bài mới."
        : "Xóa bài bị từ chối để đăng lại bài mới?";
    if (!window.confirm(msg)) return;
    setWithdrawing(true);
    const res = await withdrawStory();
    setWithdrawing(false);
    if (res.ok) {
      toast("Đã hủy bài — bạn có thể đăng lại bài mới.", "success");
      setMyStory(null);
      void load();
    } else {
      toast(res.error ?? "Không hủy được bài — thử lại.", "warning");
    }
  };

  const openDetail = async (s: BinhChonStory) => {
    setDetail(s);
    setDetailLoading(true);
    const detailRes = await fetch(`/api/binh-chon?storyId=${s.id}`).then((r) => r.json());
    if (detailRes?.ok && detailRes.story) setDetail(detailRes.story as BinhChonStory);
    setDetailLoading(false);
  };

  const rankOf = (id: number) => {
    const sorted = [...topStories].sort((a, b) => b.voteCount - a.voteCount || a.id - b.id);
    const idx = sorted.findIndex((x) => x.id === id);
    return idx >= 0 && idx < 3 ? idx + 1 : undefined;
  };

  const bumpHonorPage = (honor: HonorKey, delta: number) => {
    setHonorPages((prev) => ({ ...prev, [honor]: Math.min(Math.max(1, prev[honor] + delta), perHonor[honor].totalPages) }));
  };
  const resetFilters = () => setHonorPages({ TRUONG: 1, TINH: 1, TW_DE_CU: 1 });

  return (
    <div className="relative min-h-screen bg-[#FFF7EE] text-[#3D1A0E] selection:bg-[#F26522]/25 selection:text-[#C4161C] overflow-hidden">
      {/* ═══════════ VỆT SÁNG CAM NỀN TRANG ═══════════ */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 z-0 select-none opacity-60"
        style={{
          background:
            "radial-gradient(ellipse 900px 480px at 50% -100px, rgba(242,101,34,0.16), transparent 72%), " +
            "radial-gradient(circle 620px at 8% 42%, rgba(255,223,126,0.20), transparent 62%), " +
            "radial-gradient(circle 560px at 92% 74%, rgba(196,22,28,0.08), transparent 60%)",
        }}
      />
      <GoldenDust className="fixed inset-0 z-0 pointer-events-none" count={22} />

      {/* ═══════════ 1. HERO GRADIENT CAM — CHỮ HIỆU HÀNH TRÌNH 3 TỐT ═══════════ */}
      <section
        className="relative z-10 overflow-hidden pt-12 pb-12 sm:pt-16 sm:pb-16 text-white"
        style={{ background: "linear-gradient(140deg, #F26522 0%, #DE3A12 55%, #C4161C 100%)" }}
      >
        {/* Tia sáng + hoa văn trang trí nhẹ */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-25"
          style={{
            background: "repeating-conic-gradient(from 0deg at 82% 18%, rgba(255,255,255,0.35) 0deg 2.2deg, transparent 2.2deg 14deg)",
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -left-24 -bottom-32 h-96 w-96 rounded-full opacity-30 blur-3xl"
          style={{ background: "radial-gradient(circle, #FFDF7E 0%, transparent 70%)" }}
        />

        <div className="relative mx-auto max-w-6xl px-4 text-center">
          {/* Nhãn cổng */}
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="inline-flex items-center gap-2 rounded-full border border-white/35 bg-white/12 px-4 py-1.5 backdrop-blur-md"
          >
            <span className="h-2 w-2 rounded-full bg-[#FFDF7E] animate-ping" />
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.22em] text-white">
              Cổng Thanh niên Trường học
            </span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6 font-serif-display text-5xl sm:text-7xl md:text-8xl lg:text-[96px] font-black leading-none tracking-tight uppercase text-white"
            style={{ textShadow: "0 8px 28px rgba(122,18,8,0.45)" }}
          >
            HÀNH TRÌNH 3 TỐT
          </motion.h1>

          {/* HÀNG NÚT CTA */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.5 }}
            className="mt-8 flex flex-wrap items-center justify-center gap-4"
          >
            <Button
              size="lg"
              className="h-12 border border-white/60 bg-white text-[#C4161C] font-black px-8 rounded-2xl shadow-[0_10px_30px_rgba(122,18,8,0.35)] hover:bg-[#FFF7EE] transition-all"
              onClick={openSubmitFlow}
            >
              <Sparkles className="h-4.5 w-4.5" /> Gửi câu chuyện vinh danh của bạn
            </Button>
          </motion.div>

          {/* Countdown nổi trên hero */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.6 }}
            className="mt-9 flex justify-center"
          >
            <RadialHUDCountdown days={cd.days} hours={cd.hours} minutes={cd.minutes} seconds={cd.seconds} />
          </motion.div>
        </div>
      </section>

      <GoldenThread className="mx-auto max-w-5xl px-4" />

      {/* ═══════════ HONORBOARD — BẢNG GƯƠNG THEO DANH HIỆU ═══════════ */}
      <HonorBoard topByHonor={topByHonor} onOpen={openDetail} />

      {/* ═══════════ BÀI DỰ THI CỦA TÔI (NẾU CÓ) ═══════════ */}
      {myStory ? (
        <section className="relative z-10 mx-auto max-w-6xl px-4 pb-4">
          <div
            className={cn(
              "flex flex-wrap items-center gap-3 rounded-2xl border px-5 py-4 shadow-sm",
              myStory.status === "APPROVED" && "border-emerald-300 bg-emerald-50 text-emerald-800",
              myStory.status === "PENDING" && "border-amber-300 bg-amber-50 text-amber-800",
              myStory.status === "REJECTED" && "border-rose-300 bg-rose-50 text-rose-800"
            )}
          >
            {myStory.status === "APPROVED" ? (
              <>
                <Award className="h-5 w-5 text-emerald-600" />
                <p className="text-sm">
                  Bài dự thi của bạn đã được duyệt và đang trong danh sách bình chọn — <strong>{myStory.voteCount} phiếu</strong>.
                </p>
              </>
            ) : myStory.status === "PENDING" ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin text-amber-600" />
                <p className="text-sm">Bài của bạn đang chờ Ban biên tập phê duyệt — thường hoàn thành trong vòng 24 giờ.</p>
              </>
            ) : (
              <>
                <AlertTriangle className="h-5 w-5 text-rose-600" />
                <p className="text-sm">
                  Bài của bạn bị từ chối: <strong>{myStory.rejectionReason ?? "không rõ lý do"}</strong>
                </p>
              </>
            )}
            {myStory.status !== "APPROVED" ? (
              <div className="ml-auto flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-rose-300 bg-white text-rose-700 hover:bg-rose-100"
                  disabled={withdrawing}
                  onClick={() => void handleWithdraw()}
                >
                  {withdrawing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                  {myStory.status === "REJECTED" ? "Hủy để đăng lại" : "Hủy đăng bài"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-[#F26522]/40 bg-white text-[#C4161C] hover:bg-[#FFF1E4]"
                  onClick={() => setSubmitOpen(true)}
                >
                  Xem lại bài đăng
                </Button>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* ═══════════ 2. BENTO GRID — 3 TRỤ CỘT + THỐNG KÊ ═══════════ */}
      <BentoGrid cd={cd} stats={stats} giftNote={campaign?.giftNote} year={campaign?.year ?? 2026} />

      <GoldenThread className="mx-auto max-w-5xl px-4 py-8" />

      {/* ═══════════ 3. TOP GƯƠNG MẶT VINH DANH (CAROUSEL) ═══════════ */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 pt-4">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F26522]/30 bg-[#FFF1E4] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#C4161C]">
              <Flame className="h-3 w-3 text-[#F26522]" /> Dẫn đầu vinh danh toàn quốc
            </div>
            <h2 className="mt-2 font-serif-display text-2xl sm:text-4xl font-black text-[#C4161C]">
              Những gương danh hiệu tiêu biểu
            </h2>
            <p className="mt-1 text-xs text-[#7A4A33]">
              Kéo ngang hoặc dùng phím điều hướng để chiêm ngưỡng những bài dự thi nhận được sự tiếp lửa nhiều nhất
            </p>
          </div>

          <div className="flex items-center gap-3">
            <span className="rounded-xl border border-[#F26522]/25 bg-white px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#C4161C]">
              TRANG {Math.min(topPage, topTotalPages)} / {topTotalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Trang trước"
                onClick={() => swiperRef.current?.slidePrev()}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F26522]/30 bg-white text-[#C4161C] shadow-sm hover:border-[#F26522] hover:bg-[#FFF1E4] transition-all"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                aria-label="Trang sau"
                onClick={() => swiperRef.current?.slideNext()}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#F26522]/30 bg-white text-[#C4161C] shadow-sm hover:border-[#F26522] hover:bg-[#FFF1E4] transition-all"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {loading && stories.length === 0 ? (
          <div className="flex h-72 items-center justify-center text-sm text-[#F26522]/70">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#F26522]" /> Đang tải danh sách vinh danh…
          </div>
        ) : topStories.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#F26522]/30 bg-white/70 px-6 py-16 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-[#F26522]" />
            <p className="mt-3 font-semibold text-[#C4161C]">Chưa có câu chuyện nào được duyệt</p>
            <p className="mt-1 text-xs text-[#7A4A33]">Hãy là người đầu tiên đăng câu chuyện phấn đấu của bạn!</p>
          </div>
        ) : (
          <Swiper
            onSwiper={(s) => (swiperRef.current = s)}
            modules={[FreeMode]}
            freeMode={{ enabled: true, momentumBounce: false }}
            grabCursor
            slidesPerView={1.15}
            spaceBetween={20}
            breakpoints={{
              640: { slidesPerView: 2.2 },
              768: { slidesPerView: 3.25 },
              1024: { slidesPerView: 4.2 },
            }}
            loop={topStories.length > perView}
            onRealIndexChange={(s) => setTopPage(Math.min(topTotalPages, Math.floor(s.realIndex / perView) + 1))}
            className="!px-1 !py-4"
          >
            {topStories.map((s) => (
              <SwiperSlide key={s.id} className="!w-auto">
                <div className="w-[250px] sm:w-[268px]">
                  <CdttbCard
                    story={s}
                    year={campaign?.year ?? 2026}
                    rank={rankOf(s.id)}
                    voted={isVoted(s.id)}
                    canVote={!ended}
                    voting={votingIds.includes(s.id)}
                    allowRevote={voteKind === "gmail"}
                    onVote={handleVote}
                    onOpen={openDetail}
                  />
                </div>
              </SwiperSlide>
            ))}
          </Swiper>
        )}
      </section>

      {/* ═══════════ 4. BẢNG VÀNG — 3 HẠNG MỤC BÌNH CHỌN TÁCH BIỆT ═══════════ */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 py-16">
        <div className="border-t border-[#F26522]/20 pt-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C4161C]">
                <Award className="h-4 w-4" /> Bảng vàng bình chọn toàn quốc
              </p>
              <h2 className="mt-2 font-serif-display text-2xl sm:text-4xl font-black text-[#C4161C]">
                3 hạng mục bình chọn tách biệt
              </h2>
            </div>
            <p className="text-xs text-[#F26522]/90 font-medium">
              Hiển thị {stats.approvedStories} câu chuyện · {stats.totalVotes} lượt tiếp lửa
            </p>
          </div>

          {/* BỘ LỌC VÀ TÌM KIẾM — áp dụng cho cả 3 hạng mục */}
          <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-[#F26522]/25 bg-white p-3 shadow-sm">
            <div className="flex rounded-xl border border-[#F26522]/25 bg-[#FFF6EE] p-1">
              {(
                [
                  { key: "hot", label: "Nhiều phiếu nhất 🔥" },
                  { key: "new", label: "Mới nhất ✨" },
                ] as { key: "hot" | "new"; label: string }[]
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => {
                    setSort(t.key);
                    resetFilters();
                  }}
                  className={cn(
                    "rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all",
                    sort === t.key
                      ? "bg-gradient-to-r from-[#F26522] to-[#C4161C] text-white shadow-sm"
                      : "text-[#7A4A33]/70 hover:text-[#C4161C]"
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F26522]/60" />
              <input
                type="text"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  resetFilters();
                }}
                placeholder="Tìm theo tên học sinh hoặc trường…"
                className="w-full rounded-xl border border-[#F26522]/25 bg-[#FFFDF9] pl-9 pr-3 py-2 text-xs text-[#3D1A0E] placeholder-stone-400 focus:border-[#F26522] focus:outline-none focus:ring-1 focus:ring-[#F26522]/40 transition-colors"
              />
            </div>

            <div className="w-full sm:w-auto min-w-[200px]">
              <select
                value={provinceId ?? ""}
                onChange={(e) => {
                  setProvinceId(e.target.value ? Number(e.target.value) : null);
                  resetFilters();
                }}
                className="w-full rounded-xl border border-[#F26522]/25 bg-[#FFFDF9] px-3 py-2 text-xs text-[#C4161C] focus:border-[#F26522] focus:outline-none transition-colors"
              >
                <option value="">Tất cả tỉnh, thành phố</option>
                {provinces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 3 HẠNG MỤC — MỖI HẠNG MỤC 1 BẢNG RIÊNG */}
          {loading && perHonor.TRUONG.stories.length === 0 && perHonor.TINH.stories.length === 0 && perHonor.TW_DE_CU.stories.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-[#F26522]/70">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-[#F26522]" /> Đang tải dữ liệu bình chọn…
            </div>
          ) : (
            HONOR_CATEGORIES.map((cat) => {
              const bucket = perHonor[cat.key];
              return (
                <div
                  key={cat.key}
                  id={cat.anchorId}
                  className="mt-9 scroll-mt-24 overflow-hidden rounded-[24px] border border-[#F26522]/25 bg-white shadow-[0_10px_36px_rgba(193,73,26,0.08)]"
                >
                  {/* Đầu hạng mục */}
                  <div className="flex flex-wrap items-center gap-3 border-b border-[#F26522]/15 px-5 py-4" style={{ background: "linear-gradient(135deg, #FFF1E4 0%, #FFF9F2 100%)" }}>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F26522] to-[#C4161C] px-3.5 py-1.5 text-[11px] font-black uppercase tracking-wider text-white shadow-sm">
                      <Medal className="h-3.5 w-3.5" /> {cat.chip}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-serif-display text-lg sm:text-xl font-black text-[#C4161C] leading-tight">{cat.title}</h3>
                      <p className="text-[11px] text-[#7A4A33]">{cat.hint}</p>
                    </div>
                    <span className="text-[11px] font-semibold text-stone-500 whitespace-nowrap">
                      {bucket.total} bài dự thi · {Math.max(...bucket.stories.map((s) => s.voteCount), 0)} phiếu cao nhất
                    </span>
                  </div>

                  {/* Lưới bài dự thi của hạng mục */}
                  {bucket.stories.length === 0 ? (
                    <div className="px-6 py-12 text-center">
                      <Sparkles className="mx-auto h-6 w-6 text-[#F26522]/60" />
                      <p className="mt-2 text-sm font-semibold text-[#C4161C]/80">Chưa có bài dự thi trong hạng mục này</p>
                    </div>
                  ) : (
                    <div className="px-4 py-6 sm:px-5">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 sm:gap-x-6 sm:gap-y-10">
                        {bucket.stories.map((s, i) => (
                          <CdttbCard
                            key={s.id}
                            story={s}
                            year={campaign?.year ?? 2026}
                            rank={sort === "hot" && bucket.page === 1 && i < 3 ? i + 1 : undefined}
                            voted={isVoted(s.id)}
                            canVote={!ended}
                            voting={votingIds.includes(s.id)}
                            allowRevote={voteKind === "gmail"}
                            onVote={handleVote}
                            onOpen={openDetail}
                          />
                        ))}
                      </div>

                      {bucket.totalPages > 1 ? (
                        <div className="mt-8 flex items-center justify-center gap-3">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={bucket.page <= 1}
                            onClick={() => bumpHonorPage(cat.key, -1)}
                            className="border-[#F26522]/30 bg-white text-[#C4161C] hover:bg-[#FFF1E4] disabled:opacity-40"
                          >
                            <ChevronLeft className="h-4 w-4" /> Trước
                          </Button>
                          <span className="rounded-xl border border-[#F26522]/25 bg-white px-3.5 py-1.5 text-xs font-bold text-[#C4161C]">
                            Hạng mục này · Trang {bucket.page} / {bucket.totalPages}
                          </span>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={bucket.page >= bucket.totalPages}
                            onClick={() => bumpHonorPage(cat.key, 1)}
                            className="border-[#F26522]/30 bg-white text-[#C4161C] hover:bg-[#FFF1E4] disabled:opacity-40"
                          >
                            Sau <ChevronRight className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* ═══════════ 5. Ý NGHĨA DANH HIỆU + QUY TRÌNH XÉT CHỌN CẤP TW ═══════════ */}
      <section className="relative z-10 mx-auto max-w-6xl px-4 pb-20">
        <div className="overflow-hidden rounded-[28px] border border-[#F26522]/25 bg-white shadow-[0_14px_45px_rgba(193,73,26,0.10)]">
          {/* Đầu section */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F26522]/15 bg-[#FFF6EE] px-6 py-5 sm:px-8">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.2em] text-[#C4161C]">
                <ScrollText className="h-4 w-4" /> Giới thiệu về danh hiệu
              </p>
              <h2 className="mt-1.5 font-serif-display text-xl sm:text-3xl font-black text-[#3D1A0E]">
                Ý nghĩa danh hiệu "Học sinh 3 tốt"
              </h2>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-hs3t.png" alt="Logo Học sinh 3 tốt" className="h-16 w-auto sm:h-20" loading="lazy" />
          </div>

          <div className="grid gap-6 px-6 py-7 sm:px-8 lg:grid-cols-[1.15fr_0.85fr]">
            {/* Cột trái: ý nghĩa của danh hiệu */}
            <div>
              <p className="text-sm leading-relaxed text-[#5B3A2A]">
                Danh hiệu <strong className="text-[#C4161C]">"Học sinh 3 tốt"</strong> là sự ghi nhận toàn diện cho
                những học sinh đạt chuẩn cả ba phương diện <strong>Đạo đức tốt — Học tập tốt — Thể lực tốt</strong>.
                Đây không đơn thuần là một tấm giấy khen: danh hiệu nuôi dưỡng lý tưởng sống đẹp, thắp sáng tinh thần
                tiên phong trong học tập, rèn luyện và tình nguyện; tạo động lực để mỗi bạn trở thành công dân tốt —
                người trẻ đủ tri thức, đủ bản lĩnh và đủ lòng nhân ái để cống hiến cho quê hương, đất nước trong
                Kỷ nguyên vươn mình của dân tộc.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-[#5B3A2A]">
                Qua cổng bình chọn, những hành trình phấn đấu thầm lặng ấy được kể lại và lan toả — mỗi gương được
                vinh danh trở thành một tấm gương truyền cảm hứng, để các bạn học sinh trên khắp cả nước nhìn thấy
                mình trong đó và cùng nhau tiến lên phía trước. Danh hiệu vì thế không phải đích đến, mà là{" "}
                <strong className="text-[#C4161C]">khởi đầu của một hành trình sống đẹp</strong> dài hơn phía trước.
              </p>
              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                {[
                  { icon: "🤝", name: "Đạo đức tốt", note: "Hạnh kiểm, lập trường tư tưởng, công tác Đoàn - Đội, tình nguyện…" },
                  { icon: "📚", name: "Học tập tốt", note: "Kết quả học tập, giải học sinh giỏi, khoa học kỹ thuật" },
                  { icon: "🏅", name: "Thể lực tốt", note: "Chuẩn thể lực, Thanh niên khỏe, giải TDTT" },
                ].map((g) => (
                  <div key={g.name} className="rounded-2xl border border-[#F26522]/20 bg-[#FFF9F2] p-3.5">
                    <p className="text-sm font-black text-[#C4161C]">
                      {g.icon} {g.name}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#7A4A33]">{g.note}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="border-[#F26522]/40 bg-white text-[#C4161C] hover:bg-[#FFF1E4]"
                  onClick={() =>
                    window.open("https://www.facebook.com/share/p/1Dt1aQtm1P/", "_blank", "noopener")
                  }
                >
                  <ScrollText className="h-3.5 w-3.5" /> Toàn văn quy chế
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="border-[#F26522]/40 bg-white text-[#C4161C] hover:bg-[#FFF1E4]"
                  onClick={() => router.push("/hoc-sinh-3-tot")}
                >
                  <Medal className="h-3.5 w-3.5" /> Hồ sơ &amp; theo dõi tiêu chí
                </Button>
              </div>
            </div>

            {/* Cột phải: quy trình xét chọn cấp TW */}
            <div className="rounded-2xl border border-[#F26522]/20 bg-[#FFF9F2] p-5">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[#C4161C]">
                <ShieldCheck className="h-3.5 w-3.5" /> Quy trình xét chọn cấp Trung ương
              </p>
              <ol className="mt-3 space-y-2.5">
                {TW_SELECTION.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5 text-xs leading-relaxed text-[#5B3A2A]">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F26522] to-[#C4161C] text-[10px] font-black text-white">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>

              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold text-amber-800">
                  <Clock3 className="h-3.5 w-3.5" /> Đã hết thời hạn nộp hồ sơ năm học 2025 – 2026
                </p>
                <p className="mt-0.5 text-[10.5px] leading-relaxed text-amber-700/90">
                  Hệ thống xét chọn nhận hồ sơ từ 10/10 đến {TW_SELECTION.deadline}; tỉnh, thành đoàn xác nhận trước{" "}
                  {TW_SELECTION.confirmDeadline}. Hẹn gặp các bạn ở kỳ xét chọn năm học tới!
                </p>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <Button
                  className="h-10 w-full rounded-xl bg-gradient-to-r from-[#F26522] to-[#C4161C] text-xs font-black text-white shadow-md hover:brightness-110"
                  onClick={() => window.open(TW_SELECTION.url, "_blank", "noopener")}
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Web xét chọn của TW Đoàn
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MODAL GỬI BÀI THI */}
      <SubmitModal
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        credentialRef={credRef}
        onSubmitted={() => {
          toast("Đã gửi bài — chờ duyệt trong 24 giờ nhé!", "success");
          void load();
        }}
      />

      {/* ═══════════ MODAL XÁC THỰC GMAIL (GOOGLE IDENTITY SERVICES) ═══════════ */}
      <Modal
        open={gAuthOpen}
        onClose={() => {
          setGAuthOpen(false);
          pendingVoteRef.current = null;
          pendingSubmitRef.current = false;
        }}
        title={
          pendingSubmitRef.current
            ? "Xác thực Gmail để gửi bài dự thi"
            : pendingVoteRef.current && isVoted(pendingVoteRef.current.id)
              ? "Xác thực Gmail khác để bình chọn tiếp"
              : "Xác thực Gmail để bình chọn"
        }
        className="max-w-lg"
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F26522] to-[#C4161C] text-white shadow-md">
            <MailCheck className="h-7 w-7" />
          </div>
          <p className="text-sm leading-relaxed text-stone-700">
            {pendingSubmitRef.current
              ? "Gửi bài dự thi không cần đăng ký tài khoản — chỉ cần xác thực nhanh bằng Gmail của bạn (mỗi Gmail gửi 1 bài)."
              : (
            <>
            Bạn đang bình chọn cho{" "}
            <strong className="text-[#C4161C]">{pendingVoteRef.current?.studentName ?? "gương vinh danh"}</strong>.
            Không cần đăng ký tài khoản — chỉ cần xác thực nhanh bằng Gmail của bạn.
            </>
              )}
          </p>
          <ul className="mx-auto max-w-xs space-y-1.5 text-left text-xs text-stone-600">
            {pendingSubmitRef.current ? (
              <li className="flex items-start gap-2">
                <Check className="mt-0.5 h-3.5 w-3.5 text-emerald-600" /> Bài dự thi qua AI kiểm duyệt và Ban biên tập
                duyệt trước khi đăng.
              </li>
            ) : (
              <>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 text-emerald-600" /> Mỗi Gmail bình chọn được nhiều gương khác nhau,
              nhưng chỉ <strong>1 lần cho mỗi gương</strong>.
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 text-emerald-600" /> Muốn bình chọn thêm? Xác thực bằng{" "}
              <strong>Gmail khác</strong> — chọn "Dùng tài khoản khác" trong bảng đăng nhập Google.
            </li>
              </>
            )}
          </ul>
          {googleEmail && !pendingSubmitRef.current ? (
            <p className="text-[11px] font-medium text-stone-500">
              Gmail đang dùng: <strong className="text-[#C4161C]">{googleEmail}</strong>
            </p>
          ) : null}
          {/* Khung đủ rộng cho nút Google render nguyên kích thước (không bị cắt/mờ — góp ý 28/11) */}
          <div ref={gBtnRef} className="flex min-h-14 w-full items-center justify-center py-1" />
          <p className="text-[11px] text-stone-400">
            Chưa có Google button? Đợi nút tải xong rồi thử lại.
          </p>
        </div>
      </Modal>

      {/* ═══════════ MODAL CHI TIẾT 3 CỘT ═══════════ */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? `Câu chuyện của ${detail.studentName}` : ""}
        wide
        className="max-w-6xl xl:max-w-7xl border-2 border-[#F26522]/50 bg-[#FFFDF9] text-stone-900 shadow-[0_25px_80px_rgba(0,0,0,0.4)]"
        footer={
          detail ? (
            <div className="flex w-full items-center justify-between">
              <span className="text-xs font-semibold text-stone-700">
                Tổng cộng <strong className="text-[#C4161C] font-black text-sm sm:text-base">{detail.voteCount}</strong> phiếu bình chọn
              </span>
              <Button
                onClick={() => {
                  const s = detail;
                  void handleVote(s);
                }}
                disabled={ended || votingIds.includes(detail.id) || (isVoted(detail.id) && voteKind === "account")}
                title={
                  votingIds.includes(detail.id)
                    ? "Đang gửi phiếu bình chọn…"
                    : isVoted(detail.id) && voteKind === "gmail"
                      ? "Bạn đã bình chọn bằng Gmail này — bấm để xác thực Gmail khác"
                      : undefined
                }
                className={cn(
                  "flex items-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold shadow-md transition-all px-4 py-2",
                  isVoted(detail.id)
                    ? cn(
                        "border border-amber-300 bg-amber-100/90 text-amber-950",
                        voteKind !== "account" && "cursor-pointer hover:bg-amber-200/80"
                      )
                    : "border border-[#F26522] bg-gradient-to-r from-[#F26522] to-[#C4161C] text-white hover:brightness-110 hover:shadow-lg active:scale-[0.98]"
                )}
              >
                {votingIds.includes(detail.id) ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Heart className={cn("h-4 w-4", isVoted(detail.id) ? "fill-amber-600 text-amber-600" : "fill-white text-white")} />
                )}
                {votingIds.includes(detail.id)
                  ? "Đang bình chọn…"
                  : isVoted(detail.id)
                    ? "Đã bình chọn"
                    : `Bình chọn cho ${detail.studentName}`}
              </Button>
            </div>
          ) : null
        }
      >
        {detail ? (() => {
          const parsed = parseStoryAndAchievements(detail.story);
          const achievements = detail.achievements?.trim()
            ? parseAchievementsText(detail.achievements)
            : parsed.achievements;
          const striveText = parsed.striveText;

          return (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* CỘT 1 (TRÁI): BỨC HÌNH + THÔNG TIN CÁ NHÂN NGAY DƯỚI HÌNH */}
              <div className="md:col-span-4 lg:col-span-3 flex flex-col gap-3">
                <div className="relative overflow-hidden rounded-2xl border-2 border-[#F26522]/50 bg-gradient-to-b from-[#FFF3E2] to-[#FFE8D6] p-1.5 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={detail.photoDataUrl ?? detail.photoThumbDataUrl}
                    alt={`Ảnh của ${detail.studentName}`}
                    className="max-h-72 w-full rounded-xl object-contain bg-stone-900/5 mx-auto cursor-zoom-in"
                    onClick={() => setPhotoLightbox({ dataUrl: detail.photoDataUrl ?? detail.photoThumbDataUrl, alt: `Ảnh của ${detail.studentName}` })}
                  />
                </div>

                {/* Bộ sưu tập 3 ảnh kèm caption tự do (YCCN 12/11/2026) — chỉ endpoint detail trả.
                    Bấm ảnh → phóng to lightbox kèm chú thích (comment) của ảnh đó (góp ý 01/12/2026) */}
                {(detail.gallery?.length ?? 0) > 0 ? (
                  <div className="grid grid-cols-3 gap-2">
                    {detail.gallery!.map((g, gi) => (
                      <figure key={gi} className="space-y-1">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={g.dataUrl}
                          alt={`Ảnh ${gi + 1} của ${detail.studentName}`}
                          className="h-24 w-full cursor-zoom-in rounded-lg border border-[#F26522]/25 bg-white object-cover shadow-2xs transition-transform hover:scale-[1.02]"
                          loading="lazy"
                          onClick={() => setPhotoLightbox({ dataUrl: g.dataUrl, caption: g.caption, alt: `Ảnh ${gi + 1} của ${detail.studentName}` })}
                        />
                        {g.caption ? (
                          <figcaption className="line-clamp-2 text-center text-[10px] leading-snug text-stone-500">
                            {g.caption}
                          </figcaption>
                        ) : null}
                      </figure>
                    ))}
                  </div>
                ) : null}

                {/* THÔNG TIN CÁ NHÂN NGAY DƯỚI HÌNH */}
                <div className="space-y-1.5 px-0.5">
                  <h3 className="font-serif-display text-xl sm:text-2xl font-black uppercase tracking-wide text-[#C4161C]">
                    {detail.studentName}
                  </h3>
                  <p className="text-xs sm:text-sm font-semibold leading-relaxed text-stone-700">
                    {detail.position ? `${detail.position} · ` : ""}
                    {detail.className ? `Lớp ${detail.className} · ` : ""}
                    {detail.orgDisplayName || detail.schoolName}
                    {detail.wardName ? ` · ${detail.wardName}` : ""}
                    {detail.provinceName ? ` · ${detail.provinceName}` : ""}
                  </p>

                  {detail.honorLevel ? (
                    <div className="pt-1">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#F26522]/35 bg-[#FFF1E4] px-2.5 py-1 text-[11px] font-bold text-[#C4161C]">
                        <Award className="h-3.5 w-3.5 text-[#F26522]" />
                        {HONOR_LEVEL_LABEL[detail.honorLevel] ?? "Danh hiệu đã đạt"}
                      </span>
                    </div>
                  ) : null}

                  {detail.quote ? (
                    <div
                      className="mt-2 rounded-lg border-l-3 border-[#F26522]/60 bg-[#FFF6EE] p-2.5 text-xs italic text-stone-700 shadow-2xs"
                      title={detail.quote}
                    >
                      <span className="line-clamp-3">&ldquo;{detail.quote}&rdquo;</span>
                    </div>
                  ) : null}
                </div>
              </div>

              {/* CỘT 2 (GIỮA): QUÁ TRÌNH PHẤN ĐẤU */}
              <div className="md:col-span-4 lg:col-span-5 flex flex-col max-h-[68vh] overflow-y-auto thin-scrollbar rounded-2xl border border-stone-200/90 bg-white p-4 sm:p-5 shadow-xs">
                <div className="sticky top-0 -mt-1 mb-3 bg-white/95 backdrop-blur-xs pb-2.5 border-b border-stone-200 flex items-center justify-between z-10">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#C4161C] flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#F26522]" /> Quá trình phấn đấu
                  </span>
                  <span className="text-[11px] text-stone-500 font-medium">
                    Cập nhật {new Date(detail.createdAt).toLocaleDateString("vi-VN")}
                  </span>
                </div>
                <div className="flex-1 text-stone-800">
                  <StoryContent content={striveText} />
                </div>
              </div>

              {/* CỘT 3 (PHẢI): Ô VÀNG VINH DANH THÀNH TÍCH NỔI BẬT */}
              <div className="md:col-span-4 lg:col-span-4 flex flex-col max-h-[68vh] overflow-y-auto thin-scrollbar">
                <GoldenAchievementColumn achievements={achievements} studentName={detail.studentName} />
              </div>
            </div>
          );
        })() : null}
      </Modal>

      {/* ═══ Lightbox phóng to ảnh hồ sơ kèm chú thích của ảnh ═══ */}
      {photoLightbox ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setPhotoLightbox(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photoLightbox.dataUrl}
              alt={photoLightbox.alt}
              className="mx-auto max-h-[76vh] w-auto max-w-full rounded-2xl border-2 border-[#F26522]/40 object-contain shadow-2xl"
            />
            {photoLightbox.caption ? (
              <p className="mx-auto max-w-xl rounded-xl bg-white/95 px-4 py-2.5 text-center text-xs italic leading-relaxed text-stone-700 shadow-lg">
                &ldquo;{photoLightbox.caption}&rdquo;
              </p>
            ) : null}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setPhotoLightbox(null)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-4 py-2 text-xs font-bold text-stone-700 shadow-lg transition-colors hover:bg-white"
              >
                <X className="h-3.5 w-3.5" /> Đóng
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Overlay chi tiết đang tải ảnh full */}
      {detailLoading ? (
        <div className="pointer-events-none fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-full border border-[#F26522]/35 bg-white/95 px-4 py-2 text-xs font-bold text-[#C4161C] shadow-xl backdrop-blur-md">
          <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin text-[#F26522]" /> Đang tải ảnh độ nét cao…
        </div>
      ) : null}
    </div>
  );
}
