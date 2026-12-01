"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, ClipboardList, PlayCircle, Trash2 } from "lucide-react";
import { useStore } from "@/lib/store-context";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Modal } from "@/components/ui/modal";
import { TableWrap, THead, Th, Tr, Td, EmptyRow } from "@/components/ui/table";
import { TaskTree } from "@/components/dashboard/task-tree";
import { ProgressStatusBadge, ConfirmStatusBadge, DeadlineBadge } from "@/components/dashboard/status-badge";
import { Progress } from "@/components/dashboard/progress-bar";
import { formatPercent } from "@/lib/utils";

export default function NhiemVuPage() {
  const { session } = useAuth();
  const store = useStore();
  const { toast } = useToast();
  const [tab, setTab] = useState<"criterias" | "mine">("criterias");
  const [selectedSetId, setSelectedSetId] = useState<number | null>(null);
  // Thu hồi phân bổ do chính đơn vị mình giao (góp ý meet 28/11: phân công thử nghiệm cũ cần xóa để gỡ badge kẹt)
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);

  const scope = useMemo(() => (session ? store.scopeIds(session) : []), [session, store]);
  const activeSet = store.activeCriteriaSet();
  const currentSet = useMemo(() => {
    if (selectedSetId) {
      const found = store.criteriaSets.find((c) => c.id === selectedSetId);
      if (found) return found;
    }
    return activeSet ?? store.criteriaSets[0];
  }, [selectedSetId, store.criteriaSets, activeSet]);

  const myAssignments = useMemo(
    () =>
      store.taskAssignments
        .filter((a) => Number(a.orgUnitId) === Number(session?.orgUnitId))
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [store.taskAssignments, session]
  );

  const subordinateAssignments = useMemo(
    () =>
      store.taskAssignments.filter(
        (a) => scope.map(Number).includes(Number(a.orgUnitId)) && Number(a.orgUnitId) !== Number(session?.orgUnitId)
      ),
    [store.taskAssignments, scope, session]
  );

  const markProgress = (id: number, status: "COMPLETED" | "IN_PROGRESS") => {
    if (!session) return;
    store.setAssignmentProgress(session, id, status);
    toast(status === "COMPLETED" ? "Đã đánh dấu nhiệm vụ HOÀN THÀNH (tiến độ 100%)." : "Đã cập nhật trạng thái đang thực hiện.");
  };

  const confirmAssignment = (id: number) => {
    if (!session) return;
    store.reviewAssignment(session, id, "CONFIRM");
    toast("Đã xác nhận kết quả nhiệm vụ của cấp dưới.");
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif-display text-xl font-bold text-stone-900">Nhiệm vụ &amp; chỉ tiêu thi đua</h1>
        <p className="mt-0.5 text-sm text-stone-500">
          Bộ tiêu chí do Trung ương ban hành — phân bổ chỉ tiêu nhiều cấp từ tỉnh xuống trường.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-xs text-stone-600">
        <span className="font-semibold text-stone-800">Luồng xử lý:</span>
        <span><b>1.</b> Đọc bộ tiêu chí &amp; nhiệm vụ được giao</span>
        <span><b>2.</b> Báo cáo số liệu hoặc bấm &quot;Đánh dấu hoàn thành&quot;</span>
        <span><b>3.</b> Cấp trên bấm &quot;Xác nhận&quot; — điểm thi đua về phiếu chấm</span>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "criterias", label: "Bộ tiêu chí & cây nhiệm vụ" },
          { value: "mine", label: "Nhiệm vụ của đơn vị tôi", count: myAssignments.length },
        ]}
      />

      {tab === "criterias" ? (
        <>
          {currentSet ? (
            <Card>
              <CardHeader
                title={currentSet.name}
                subtitle={`Mã ${currentSet.code} · Năm ${currentSet.year} · Tổng tối đa ${currentSet.totalPoints} điểm · ${currentSet.status === "ACTIVE" ? "Đang áp dụng" : currentSet.status}`}
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    {store.criteriaSets.length > 1 && (
                      <select
                        value={currentSet.id}
                        onChange={(e) => setSelectedSetId(Number(e.target.value))}
                        className="rounded-lg border border-stone-200 bg-white py-1 px-2.5 text-xs font-medium text-stone-700 shadow-xs focus:border-blue-600 focus:outline-none"
                      >
                        {store.criteriaSets.map((cs) => (
                          <option key={cs.id} value={cs.id}>
                            {cs.name} ({cs.year})
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="rounded-full bg-doan-50 px-3 py-1 text-xs font-bold text-doan-700">
                      {currentSet.totalPoints} điểm
                    </span>
                  </div>
                }
              />
              <CardBody className="p-0">
                <TaskTree criteriaSetId={currentSet.id} scope={scope} />
              </CardBody>
            </Card>
          ) : null}

          {subordinateAssignments.length > 0 ? (
            <Card>
              <CardHeader
                title="Chỉ tiêu đã phân bổ cho cấp dưới"
                subtitle="Đối chiếu tổng chỉ tiêu phân bổ với chỉ tiêu được giao"
              />
              <CardBody className="p-0">
                <TableWrap>
                  <THead>
                      <Th>Nhiệm vụ</Th>
                      <Th>Đơn vị nhận</Th>
                      <Th>Chỉ tiêu</Th>
                      <Th>Đã đạt</Th>
                      <Th>Tiến độ</Th>
                      <Th>Hạn</Th>
                      <Th>Xác nhận</Th>
                      <Th />
                  </THead>
                  <tbody>
                    {subordinateAssignments.map((a) => {
                      const task = store.tasks.find((t) => t.id === a.taskId);
                      const targets = store.targetsOf(a.id);
                      return (
                        <Tr key={a.id}>
                          <Td className="max-w-56 truncate text-xs font-medium">{task?.title}</Td>
                          <Td className="text-xs">{store.orgName(a.orgUnitId)}</Td>
                          <Td className="text-xs">
                            {targets.map((t) => {
                              const m = store.taskMetrics.find((x) => x.id === t.taskMetricId);
                              return (
                                <div key={t.id}>
                                  {t.targetValue.toLocaleString("vi-VN")} {m?.unitOfMeasure}
                                </div>
                              );
                            })}
                          </Td>
                          <Td className="text-xs font-semibold text-doan-700">
                            {targets.map((t) => (
                              <div key={t.id}>
                                {t.achievedValue.toLocaleString("vi-VN")}
                              </div>
                            ))}
                          </Td>
                          <Td className="w-32">
                            <div className="flex items-center gap-2">
                              <Progress value={a.completionRate} className="w-16" />
                              <span className="text-xs">{formatPercent(a.completionRate)}</span>
                            </div>
                            <ProgressStatusBadge status={a.progressStatus} />
                          </Td>
                          <Td>
                            <DeadlineBadge dueDate={a.dueDate} />
                          </Td>
                          <Td><ConfirmStatusBadge status={a.confirmStatus} /></Td>
                          <Td>
                            <div className="flex items-center gap-2">
                              {session && a.confirmStatus !== "CONFIRMED" ? (
                                <Button size="sm" variant="outline" onClick={() => confirmAssignment(a.id)}>
                                  <CheckCircle2 className="h-3.5 w-3.5" /> Xác nhận
                                </Button>
                              ) : null}
                              {session && Number(a.assignedByOrgUnitId) === Number(session.orgUnitId) ? (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="text-red-600 hover:border-red-300 hover:bg-red-50"
                                  onClick={() => setConfirmRevokeId(a.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" /> Thu hồi
                                </Button>
                              ) : null}
                              <Link
                                href={`/quan-tri/nhiem-vu/phan-cong/${a.id}`}
                                className="text-xs font-medium text-doan-600 hover:underline"
                              >
                                Chi tiết
                              </Link>
                            </div>
                          </Td>
                        </Tr>
                      );
                    })}
                    {subordinateAssignments.length === 0 ? (
                      <EmptyRow colSpan={8} message="Bạn chưa phân bổ nhiệm vụ nào cho cấp dưới." />
                    ) : null}
                  </tbody>
                </TableWrap>
              </CardBody>
            </Card>
          ) : null}
        </>
      ) : (
        <Card>
          <CardHeader
            title="Nhiệm vụ đơn vị bạn nhận"
            subtitle="Báo cáo số liệu định kỳ hoặc đánh dấu hoàn thành nhanh — cấp trên sẽ xác nhận kết quả"
          />
          <CardBody className="p-0">
            {myAssignments.length === 0 ? (
              <div className="flex flex-col items-center py-12 text-center">
                <ClipboardList className="h-8 w-8 text-stone-300" />
                <p className="mt-3 text-sm text-stone-400">Đơn vị của bạn chưa nhận nhiệm vụ nào.</p>
              </div>
            ) : (
              <ul className="divide-y divide-stone-100">
                {myAssignments.map((a) => {
                  const task = store.tasks.find((t) => t.id === a.taskId);
                  const targets = store.targetsOf(a.id);
                  return (
                    <li key={a.id} className="flex flex-wrap items-start gap-3 px-5 py-4">
                      <Link href={`/quan-tri/nhiem-vu/phan-cong/${a.id}`} className="min-w-0 flex-1 hover:opacity-90">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="flex-1 text-sm font-semibold text-stone-900">{task?.title}</p>
                          <DeadlineBadge dueDate={a.dueDate} />
                          <ProgressStatusBadge status={a.progressStatus} />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-[11px] text-stone-500">
                          <span>Giao bởi: {store.orgName(a.assignedByOrgUnitId)}</span>
                          {targets.map((t) => {
                            const m = store.taskMetrics.find((x) => x.id === t.taskMetricId);
                            return (
                              <span key={t.id}>
                                {m?.name}: <b className="text-stone-700">{t.achievedValue.toLocaleString("vi-VN")}/{t.targetValue.toLocaleString("vi-VN")}</b> {m?.unitOfMeasure}
                              </span>
                            );
                          })}
                        </div>
                        <Progress value={a.completionRate} className="mt-2.5" />
                        <p className="mt-1 text-right text-[11px] font-medium text-stone-500">{formatPercent(a.completionRate)} hoàn thành</p>
                      </Link>
                      <div className="flex shrink-0 flex-col gap-1.5">
                        {a.progressStatus !== "COMPLETED" ? (
                          <Button size="sm" variant="outline" onClick={() => markProgress(a.id, "COMPLETED")}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Đánh dấu hoàn thành
                          </Button>
                        ) : null}
                        {a.progressStatus === "NOT_STARTED" ? (
                          <Button size="sm" variant="secondary" onClick={() => markProgress(a.id, "IN_PROGRESS")}>
                            <PlayCircle className="h-3.5 w-3.5" /> Bắt đầu thực hiện
                          </Button>
                        ) : null}
                        <Link href={`/quan-tri/nhiem-vu/phan-cong/${a.id}`} className="text-center text-[11px] font-medium text-doan-600 hover:underline">
                          Báo cáo số liệu chi tiết →
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      )}

      {/* Modal xác nhận thu hồi phân bổ (chỉ đơn vị trực tiếp giao mới thấy nút) */}
      <Modal
        open={confirmRevokeId !== null}
        onClose={() => setConfirmRevokeId(null)}
        title="Thu hồi phân bổ"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRevokeId(null)}>
              Hủy
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!session || confirmRevokeId === null) return;
                store.revokeAssignment(session, confirmRevokeId);
                setConfirmRevokeId(null);
                toast("Đã thu hồi phân bổ — xóa khỏi hệ thống.", "success");
              }}
            >
              Xác nhận thu hồi
            </Button>
          </>
        }
      >
        <p className="text-sm text-stone-600">
          Thu hồi sẽ XÓA lượt phân bổ này cùng toàn bộ chỉ tiêu, kết quả báo cáo và kiểm định liên quan khỏi hệ
          thống. Thao tác không thể hoàn tác.
        </p>
      </Modal>
    </div>
  );
}
