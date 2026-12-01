"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  UserCircle, LogIn, LogOut, Coins, FileEdit, FolderUp, HeartHandshake, Award, ArrowRight, MessageSquareQuote, MessagesSquare, CheckCircle2, Pencil, Loader2,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useStore } from "@/lib/store-context";
import { useToast } from "@/lib/toast-context";
import { callPublicApi } from "@/lib/public-api-client";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { Field, Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CountUp } from "@/components/public/reveal";
import { formatDate, relTime } from "@/lib/utils";
import { CONTRIBUTION_POINTS } from "@/types";
import type { ContributionKind, Feedback } from "@/types";

/** Phản ánh của tôi — tóm tắt do GET /api/phan-anh trả (không nằm trong store của đoàn viên) */
type MyFeedback = Pick<Feedback, "id" | "trackingCode" | "title" | "status" | "submittedAt">;

/** Yêu cầu sửa thông tin chờ đơn vị xác nhận — do GET /api/ho-so/yeu-cau?mine=1 trả */
type ChangeRequest = {
  id: number;
  kind: "INFO" | "UNIT";
  status: "PENDING" | "APPROVED" | "REJECTED";
  newContactPosition: string;
  newOrgUnitName: string;
  currentOrgUnitName: string;
  rejectReason: string;
  createdAt: string;
};

const KIND_META: Record<ContributionKind, { label: string; icon: typeof FileEdit; tone: string }> = {
  POST: { label: "Bài viết", icon: FileEdit, tone: "bg-sky-50 text-sky-600" },
  RESOURCE: { label: "Tài nguyên", icon: FolderUp, tone: "bg-violet-50 text-violet-600" },
  PROJECT: { label: "Dự án tình nguyện", icon: HeartHandshake, tone: "bg-emerald-50 text-emerald-600" },
  HS3T: { label: "Hồ sơ 3 tốt", icon: Award, tone: "bg-amber-50 text-amber-600" },
};

export default function TaiKhoanPage() {
  const { session, logout, refreshSession } = useAuth();
  const router = useRouter();
  const store = useStore();
  const { toast } = useToast();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [myFeedbacks, setMyFeedbacks] = useState<MyFeedback[]>([]);
  const accountId = session?.accountId;
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void callPublicApi<{ feedbacks: MyFeedback[] }>("/api/phan-anh").then((r) => {
      if (alive && r.ok) setMyFeedbacks(r.feedbacks);
    });
    return () => {
      alive = false;
    };
  }, [accountId]);

  // ===== Sửa thông tin cá nhân qua xác nhận đơn vị (góp ý 01/12/2026) =====
  const [editOpen, setEditOpen] = useState(false);
  const [myRequests, setMyRequests] = useState<ChangeRequest[]>([]);
  const [editName, setEditName] = useState("");
  const [editClass, setEditClass] = useState("");
  const [editPosition, setEditPosition] = useState("");
  const [editUnitId, setEditUnitId] = useState<number | "">("");
  const [schools, setSchools] = useState<{ id: number; name: string }[]>([]);
  const [savingBasic, setSavingBasic] = useState(false);
  const [sendingInfo, setSendingInfo] = useState(false);
  const [sendingUnit, setSendingUnit] = useState(false);

  const pendingCount = myRequests.filter((r) => r.status === "PENDING").length;

  const loadMyRequests = () => {
    if (!accountId) return;
    void fetch("/api/ho-so/yeu-cau?mine=1")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.items)) setMyRequests(d.items as ChangeRequest[]);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!accountId) return;
    loadMyRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  // Danh sách trường học cấp 4 cho yêu cầu chuyển đơn vị
  useEffect(() => {
    if (!editOpen || schools.length > 0) return;
    void fetch("/api/org-units")
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.units)) {
          setSchools(
            (d.units as { id: number; name: string; orgLevel: number; isActive?: boolean }[])
              .filter((u) => u.orgLevel === 4 && (u.isActive ?? true))
              .sort((a, b) => a.name.localeCompare(b.name, "vi"))
              .map((u) => ({ id: u.id, name: u.name })),
          );
        }
      })
      .catch(() => undefined);
  }, [editOpen, schools.length]);

  const openEditModal = () => {
    setEditName(session?.contactPerson ?? "");
    setEditClass(session?.className ?? "");
    setEditPosition(session?.contactPosition ?? "");
    setEditUnitId("");
    setEditOpen(true);
    loadMyRequests();
  };

  const saveBasic = async () => {
    if (savingBasic) return;
    setSavingBasic(true);
    try {
      const res = await fetch("/api/ho-so", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contactPerson: editName, className: editClass }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        await refreshSession();
        toast("Đã lưu họ tên và lớp của bạn.", "success");
      } else {
        toast(data?.error ?? "Không thể lưu thông tin.", "warning");
      }
    } catch {
      toast("Lỗi kết nối khi lưu thông tin.", "warning");
    } finally {
      setSavingBasic(false);
    }
  };

  const sendChangeRequest = async (kind: "INFO" | "UNIT") => {
    const busy = kind === "INFO" ? sendingInfo : sendingUnit;
    if (busy) return;
    const setter = kind === "INFO" ? setSendingInfo : setSendingUnit;
    setter(true);
    try {
      const res = await fetch("/api/ho-so/yeu-cau", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "INFO"
            ? { kind, contactPosition: editPosition }
            : { kind, newOrgUnitId: editUnitId || undefined },
        ),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        toast(
          kind === "INFO"
            ? "Đã gửi yêu cầu chức vụ mới — đơn vị của bạn sẽ xác nhận."
            : "Đã gửi yêu cầu chuyển đơn vị — đơn vị MỚI sẽ xác nhận.",
          "success",
        );
        loadMyRequests();
      } else {
        toast(data?.error ?? "Không thể gửi yêu cầu.", "warning");
      }
    } catch {
      toast("Lỗi kết nối khi gửi yêu cầu.", "warning");
    } finally {
      setter(false);
    }
  };

  if (!session) {
    return (
      <div className="mx-auto max-w-md px-4 py-24 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-doan-50 text-doan-600">
          <UserCircle className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-xl font-bold text-stone-900">Tài khoản của tôi</h1>
        <p className="mt-2 text-sm leading-relaxed text-stone-500">
          Đăng nhập bằng tài khoản Đoàn viên để theo dõi điểm đóng góp, bài viết đã gửi,
          hồ sơ Học sinh 3 tốt và tiến trình phản ánh của bạn.
        </p>
        <Link
          href="/dang-nhap"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-doan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-doan-700"
        >
          <LogIn className="h-4 w-4" /> Đăng nhập ngay
        </Link>
      </div>
    );
  }

  const myPoints = store.contributions.filter((c) => c.accountId === session.accountId);
  const totalPoints = myPoints.reduce((s, c) => s + c.points, 0);
  const byKind = (kind: ContributionKind) =>
    myPoints.filter((c) => c.kind === kind).reduce((s, c) => s + c.points, 0);

  const myContributions = store.memberContributions.filter((c) => c.contributorAccountId === session.accountId);
  const myProjects = store.volunteerProjects.filter(
    (p) => (p.submittedByAccountId === session.accountId || (p as { accountId?: number }).accountId === session.accountId) ||
      (session.email && p.submitterEmail?.toLowerCase() === session.email.toLowerCase())
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="h-1 w-12 rounded-full bg-gradient-to-r from-blue-600 to-cyan-400" />
      <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Tài khoản của tôi</h1>

      <div className="mt-8 grid gap-6 lg:grid-cols-5">
        {/* ===== Cột trái: hồ sơ + điểm đóng góp ===== */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardBody className="flex items-center gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-lg font-bold text-white">
                {session.contactPerson.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-stone-900">{session.contactPerson}</p>
                <p className="truncate text-xs text-stone-500">{session.orgUnitName}</p>
                <p className="mt-1 truncate text-[11px] text-stone-400">
                  {session.email} · @{session.username}
                </p>
                {pendingCount > 0 ? (
                  <span className="mt-1 inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                    {pendingCount} thay đổi đang chờ đơn vị xác nhận
                  </span>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col gap-1.5">
                {session.role === "DOAN_VIEN" ? (
                  <button
                    onClick={openEditModal}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                    aria-label="Sửa thông tin"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Sửa thông tin
                  </button>
                ) : null}
                <button
                  onClick={() => { logout(); router.push("/"); }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-2 text-xs font-semibold text-stone-500 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                  aria-label="Đăng xuất"
                >
                  <LogOut className="h-3.5 w-3.5" /> Đăng xuất
                </button>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Điểm đóng góp" subtitle="Gửi bài, tài nguyên, dự án và hoàn thành hồ sơ 3 tốt đều được cộng điểm" />
            <CardBody>
              <div className="flex items-end gap-2">
                <span className="text-4xl font-black text-doan-600">
                  <CountUp value={totalPoints} />
                </span>
                <span className="pb-1 text-xs font-medium text-stone-400">điểm đóng góp</span>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                {(Object.keys(CONTRIBUTION_POINTS) as ContributionKind[]).map((kind) => {
                  const meta = KIND_META[kind];
                  const pts = byKind(kind);
                  return (
                    <div key={kind} className="flex items-center gap-2.5 rounded-xl bg-stone-50 px-3 py-2.5">
                      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${meta.tone}`}>
                        <meta.icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] text-stone-500">{meta.label}</p>
                        <p className="text-sm font-bold text-stone-800">{pts} điểm</p>
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 text-[11px] leading-relaxed text-stone-400">
                Quy tắc cộng điểm: bài viết +{CONTRIBUTION_POINTS.POST} · tài nguyên +{CONTRIBUTION_POINTS.RESOURCE} ·
                dự án tình nguyện +{CONTRIBUTION_POINTS.PROJECT} · hồ sơ 3 tốt được chốt danh hiệu +{CONTRIBUTION_POINTS.HS3T}.
              </p>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Không gian hoạt động Đoàn viên" subtitle="Các chức năng công khai Đoàn viên được quyền tham gia" />
            <CardBody className="space-y-2 p-3">
              <Link
                href="/dien-dan"
                className="flex items-center justify-between rounded-xl p-2.5 transition-colors hover:bg-stone-50 border border-stone-100"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600">
                    <MessagesSquare className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-stone-800">Diễn đàn ẩn danh</p>
                    <p className="truncate text-[11px] text-stone-400">Chia sẻ tâm tư, câu chuyện học đường</p>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              </Link>

              <Link
                href="/du-an-tinh-nguyen"
                className="flex items-center justify-between rounded-xl p-2.5 transition-colors hover:bg-stone-50 border border-stone-100"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <HeartHandshake className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-stone-800">Dự án tình nguyện</p>
                    <p className="truncate text-[11px] text-stone-400">Gửi &amp; tham gia dự án cộng đồng</p>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              </Link>

              <Link
                href="/phan-anh"
                className="flex items-center justify-between rounded-xl p-2.5 transition-colors hover:bg-stone-50 border border-stone-100"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                    <MessageSquareQuote className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-stone-800">Phản ánh &amp; Khiếu nại</p>
                    <p className="truncate text-[11px] text-stone-400">Bạo lực học đường, an toàn, tâm tư</p>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              </Link>

              <Link
                href="/binh-chon-hs3t"
                className="flex items-center justify-between rounded-xl p-2.5 transition-colors hover:bg-stone-50 border border-stone-100"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                    <Award className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-stone-800">Bình chọn Học sinh 3 tốt</p>
                    <p className="truncate text-[11px] text-stone-400">Bình chọn &amp; gửi gương tiêu biểu</p>
                  </div>
                </div>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-400" />
              </Link>
            </CardBody>
          </Card>
        </div>

        {/* ===== Cột phải: đóng góp + phản ánh ===== */}
        <div className="space-y-6 lg:col-span-3">
          <Card>
            <CardHeader
              title="Đóng góp của tôi"
              subtitle="Bài viết chuyên mục bạn gửi — qua AI kiểm duyệt và Ban Biên tập duyệt đăng"
            />
            <CardBody>
              {myContributions.length === 0 ? (
                <div className="rounded-xl bg-stone-50 px-4 py-6 text-center">
                  <p className="text-sm text-stone-500">Bạn chưa gửi bài đóng góp nào.</p>
                  <Link
                    href="/tin-tuc"
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-doan-600 hover:underline"
                    onClick={() => toast("Mở trang tin tức, chọn \"Đóng góp bài viết\" để gửi bài.", "info")}
                  >
                    Gửi bài đầu tiên <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {myContributions.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-start gap-3 py-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
                        <FileEdit className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-stone-800">{c.title}</p>
                        <p className="mt-0.5 text-[11px] text-stone-400">
                          {c.categoryTag} · {mounted ? relTime(c.createdAt) : formatDate(c.createdAt)}
                          {c.aiVerdict === "FLAGGED" ? " · AI gắn cờ, chờ kiểm duyệt thủ công" : ""}
                        </p>
                        {c.status === "REJECTED" && c.rejectionReason ? (
                          <p className="mt-1 rounded-lg bg-red-50 px-2.5 py-1.5 text-[11px] text-red-600">{c.rejectionReason}</p>
                        ) : null}
                      </div>
                      {c.status === "PENDING" ? <Badge tone="yellow">Chờ duyệt</Badge>
                        : c.status === "APPROVED" ? (
                          <Link href={`/tin-tuc/${c.postSlug}`} className="shrink-0">
                            <Badge tone="green">Đã đăng</Badge>
                          </Link>
                        ) : <Badge tone="red">Từ chối</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Phản ánh của tôi"
              subtitle="Phản ánh bạn gửi khi đăng nhập — theo dõi tiến trình xử lý tại đây"
            />
            <CardBody>
              {myFeedbacks.length === 0 ? (
                <div className="rounded-xl bg-stone-50 px-4 py-6 text-center">
                  <p className="text-sm text-stone-500">Bạn chưa gửi phản ánh nào khi đăng nhập.</p>
                  <Link
                    href="/phan-anh"
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-doan-600 hover:underline"
                  >
                    <MessageSquareQuote className="h-3.5 w-3.5" /> Gửi phản ánh
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {myFeedbacks.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-start gap-3 py-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <MessageSquareQuote className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link href={`/phan-anh/${f.trackingCode}`} className="block truncate text-sm font-medium text-stone-800 hover:text-doan-600 hover:underline">
                          {f.title}
                        </Link>
                        <p className="mt-0.5 font-mono text-[11px] text-stone-400">
                          {f.trackingCode} · {mounted ? relTime(f.submittedAt) : formatDate(f.submittedAt)}
                        </p>
                      </div>
                      {f.status === "NEW" ? <Badge tone="blue">Tiếp nhận</Badge>
                        : f.status === "IN_PROGRESS" ? <Badge tone="yellow">Đang xử lý</Badge>
                        : f.status === "RESOLVED" ? <Badge tone="green">Đã giải quyết</Badge>
                        : <Badge tone="gray">Đã đóng</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          {/* ===== Dự án tình nguyện của tôi ===== */}
          <Card>
            <CardHeader
              title="Dự án tình nguyện của tôi"
              subtitle="Các dự án tình nguyện bạn gửi vào Ngân hàng dự án — theo dõi tiến trình và duyệt công khai"
            />
            <CardBody>
              {myProjects.length === 0 ? (
                <div className="rounded-xl bg-stone-50 px-4 py-6 text-center">
                  <p className="text-sm text-stone-500">Bạn chưa gửi dự án tình nguyện nào.</p>
                  <Link
                    href="/du-an-tinh-nguyen"
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-doan-600 hover:underline"
                  >
                    <HeartHandshake className="h-3.5 w-3.5" /> Gửi dự án tình nguyện <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : (
                <ul className="divide-y divide-stone-100">
                  {myProjects.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-start gap-3 py-3">
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                        <HeartHandshake className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <Link href={`/du-an-tinh-nguyen?id=${p.id}`} className="block truncate text-sm font-medium text-stone-800 hover:text-doan-600 hover:underline">
                          {p.projectName}
                        </Link>
                        <p className="mt-0.5 text-[11px] text-stone-400">
                          {p.schoolName} · {p.province}
                          {p.phase ? ` · ${p.phase === "DANG_TUYEN" ? "Đang tuyển" : p.phase === "DANG_TRIEN_KHAI" ? "Đang triển khai" : "Hoàn thành"}` : ""}
                        </p>
                      </div>
                      {p.status === "PENDING" ? <Badge tone="yellow">Chờ duyệt</Badge>
                        : p.status === "APPROVED" ? <Badge tone="green">Đã duyệt</Badge>
                        : <Badge tone="red">Từ chối</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      </div>

      {/* ===== Modal Sửa thông tin cá nhân qua xác nhận đơn vị ===== */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Sửa thông tin cá nhân">
        <div className="space-y-5">
          {/* Lưu ngay */}
          <div className="rounded-xl border border-stone-200 p-3.5">
            <p className="text-xs font-bold text-stone-800">Họ tên &amp; lớp</p>
            <p className="mt-0.5 text-[11px] text-stone-400">Lưu áp dụng ngay, không cần xác nhận.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Họ và tên">
                <Input value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={150} />
              </Field>
              <Field label="Lớp / Chi đoàn">
                <Input value={editClass} onChange={(e) => setEditClass(e.target.value)} maxLength={100} placeholder="12A1" />
              </Field>
            </div>
            <div className="mt-2 flex justify-end">
              <Button size="sm" onClick={saveBasic} disabled={savingBasic}>
                {savingBasic ? <Loader2 className="h-4 w-4 animate-spin" /> : "Lưu ngay"}
              </Button>
            </div>
          </div>

          {/* Chức vụ — đơn vị hiện tại xác nhận */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5">
            <p className="text-xs font-bold text-stone-800">Chức vụ trong Đoàn</p>
            <p className="mt-0.5 text-[11px] text-amber-700">
              Chức vụ mới chỉ hiển thị sau khi đơn vị hiện tại của bạn xác nhận.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Chức vụ mới">
                  <Input
                    value={editPosition}
                    onChange={(e) => setEditPosition(e.target.value)}
                    maxLength={150}
                    placeholder="Ủy viên BCH Chi đoàn..."
                  />
                </Field>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => sendChangeRequest("INFO")}
                disabled={sendingInfo || !editPosition.trim()}
              >
                {sendingInfo ? <Loader2 className="h-4 w-4 animate-spin" /> : "Gửi xác nhận đơn vị"}
              </Button>
            </div>
          </div>

          {/* Chuyển đơn vị — đơn vị mới xác nhận */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5">
            <p className="text-xs font-bold text-stone-800">Chuyển trường / đơn vị</p>
            <p className="mt-0.5 text-[11px] text-blue-700">
              Yêu cầu chuyển chỉ hiển thị sau khi ĐOÀN TRƯỜNG MỚI xác nhận. Đơn vị chưa có tài khoản riêng thì Ban
              Trung ương duyệt.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <div className="min-w-0 flex-1">
                <Field label="Đơn vị mới">
                  <select
                    value={editUnitId}
                    onChange={(e) => setEditUnitId(e.target.value ? Number(e.target.value) : "")}
                    className="w-full rounded-lg border border-stone-200 bg-white py-2 px-3 text-sm text-stone-800 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="">-- Chọn trường / đơn vị mới --</option>
                    {schools.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => sendChangeRequest("UNIT")}
                disabled={sendingUnit || !editUnitId}
              >
                {sendingUnit ? <Loader2 className="h-4 w-4 animate-spin" /> : "Gửi yêu cầu chuyển đơn vị"}
              </Button>
            </div>
          </div>

          {/* Danh sách yêu cầu đã gửi */}
          <div>
            <p className="text-xs font-bold text-stone-800">Yêu cầu của tôi</p>
            {myRequests.length === 0 ? (
              <p className="mt-1 text-[11px] text-stone-400">Chưa có yêu cầu nào được gửi.</p>
            ) : (
              <ul className="mt-1.5 space-y-1.5">
                {myRequests.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-stone-800">
                        {r.kind === "INFO" ? `Chức vụ mới: ${r.newContactPosition}` : `Chuyển sang ${r.newOrgUnitName}`}
                      </p>
                      <p className="text-[11px] text-stone-400">
                        {mounted ? relTime(r.createdAt) : formatDate(r.createdAt)}
                        {r.status === "REJECTED" && r.rejectReason ? ` · Lý do từ chối: ${r.rejectReason}` : ""}
                      </p>
                    </div>
                    {r.status === "PENDING" ? (
                      <Badge tone="yellow">Chờ đơn vị xác nhận</Badge>
                    ) : r.status === "APPROVED" ? (
                      <Badge tone="green">Đã xác nhận</Badge>
                    ) : (
                      <Badge tone="red">Không được duyệt</Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
