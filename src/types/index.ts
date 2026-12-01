/**
 * Kiểu dữ liệu mock — đặt tên khớp 43 bảng trong THIET-KE-SCHEMA (1).md.
 * Prototype: chỉ giữ các trường phục vụ giao diện, id khớp chéo giữa các file data.
 */

import type { Role } from "@/lib/auth-context";

/* ============ 3.1. Tổ chức & Tài khoản ============ */

/** Phân khối tổ chức Đoàn (4 khối) — null với đơn vị quản lý toàn khối (TW, tỉnh/thành đoàn) */
export type OrgBlock = "DAN_CU" | "TRUONG_HOC" | "CO_QUAN" | "VU_TRANG";

export interface OrgUnit {
  id: number;
  parentId: number | null;
  code: string;
  name: string;
  shortName: string;
  orgLevel: 1 | 2 | 3 | 4 | 5; // 1=TW · 2=Tỉnh,Thành/Trực thuộc TW (39 đơn vị) · 3=Cấp cơ sở · 4=Dưới cơ sở · 5=Dưới cơ sở
  adminUnitName: string;
  schoolTypeName?: string;
  address?: string;
  isActive: boolean;
  block?: OrgBlock;
  /** Đường dẫn cây tổ chức "/1/115/149/150/" — chỉ có ở dữ liệu nạp từ DB (seed tĩnh không có) */
  path?: string;
}

export interface SchoolType {
  id: number;
  code: string;
  name: string;
}

export interface RoleDef {
  id: number;
  code: Role;
  name: string;
  description: string;
}

export interface Permission {
  id: number;
  code: string;
  name: string;
  module: string;
}

/** role_permissions: ma trận phân quyền demo */
export const ROLE_PERMISSIONS: Record<string, string[]> = {
  QUAN_TRI_TW: ["*"],
  // Tỉnh: KHÔNG quyền feedback.* (khiếu nại/phản ánh — chỉ TW + cấp cơ sở xem, chỉ đạo 01/12/2026)
  QUAN_TRI_TINH: [
    "activity.view", "activity.review", "task.assign", "task.review",
    "score.manage", "report.manage", "ranking.manage", "document.issue",
    "resource.manage", "system.orgtree.view", "system.account.manage",
    "hs3t.view", "hs3t.review", "project.manage",
  ],
  QUAN_TRI_CAP3: [
    "activity.view", "activity.review", "task.assign", "task.review",
    "score.view", "report.manage", "document.view", "feedback.view", "resource.view",
    "hs3t.view", "hs3t.review", "project.manage",
  ],
  DON_VI: [
    "activity.create", "activity.view", "task.update", "report.create",
    "document.view", "resource.view", "hs3t.view", "project.manage",
  ],
  BIEN_TAP_VIEN: [
    "activity.view", "post.manage", "post.publish", "document.view", "resource.manage",
  ],
  DOAN_VIEN: ["forum.interact"],
};

export interface Account {
  id: number;
  orgUnitId: number;
  username: string;
  email: string;
  phone?: string;
  contactPerson: string;
  contactPosition: string;
  chucDanh?: string;
  grantedPerms?: string[];
  permCount?: number;
  className?: string;
  role: Role;
  status: "PENDING" | "ACTIVE" | "LOCKED" | "DISABLED";
  lastLoginAt?: string;
}

/* ============ 3.2. Hoạt động ============ */

export type ActivityStatus = "DRAFT" | "SUBMITTED" | "REVISED";
export type ActivityConfirmStatus =
  | "NOT_REQUIRED" | "PENDING" | "CONFIRMED" | "NEEDS_INFO" | "REJECTED";

export interface ActivityLink {
  id: number;
  activityId: number;
  platform: "FACEBOOK" | "WEBSITE" | "ZALO" | "TIKTOK" | "YOUTUBE" | "PRESS" | "OTHER";
  url: string;
  note?: string;
}

export interface Activity {
  id: number;
  orgUnitId: number;
  title: string;
  summary: string;
  startDate: string;
  endDate: string;
  location?: string;
  participantCount?: number;
  activityType: "TASK_BASED" | "GENERAL";
  status: ActivityStatus;
  confirmStatus: ActivityConfirmStatus;
  categoryIds: number[];
  links: ActivityLink[];
  imageSeed: number;
  reviewNote?: string;
  createdAt: string;
  updatedAt?: string;
  taskId?: number;
  taskMetricId?: number;
  metricContributionValue?: number;
}

/* ============ 3.3. Nhiệm vụ, Chỉ tiêu & Đánh giá ============ */

export interface CriteriaSet {
  id: number;
  code: string;
  name: string;
  year: number;
  ownerOrgUnitId: number;
  targetOrgLevel?: number;
  totalPoints: number;
  status: "DRAFT" | "ACTIVE" | "CLOSED" | "ARCHIVED";
}

export interface TaskMetric {
  id: number;
  taskId: number;
  code: string;
  name: string;
  unitOfMeasure: string;
  aggregationType: "SUM" | "COUNT" | "AVG" | "MAX" | "PERCENT";
  /** Điểm tối đa của điều kiện chấm (BTS 2027 — trích cột Điểm trong Excel) */
  maxPoints?: number;
  /** Nguyên tắc chấm điểm — thang điểm chi tiết từng mức */
  scoringLadder?: string;
  /** Yêu cầu trong đánh giá kết quả thực hiện */
  requirement?: string;
  /** Yêu cầu minh chứng hình ảnh, đường link */
  evidence?: string;
  /** Thời gian thực hiện điều kiện chấm (Quý I–IV) */
  period?: string;
  /** Bộ phận phụ trách của TW */
  dept?: string;
}

export interface Task {
  id: number;
  criteriaSetId: number | null;
  parentTaskId: number | null;
  code: string;
  title: string;
  description?: string;
  taskKind: "TASK" | "CRITERION";
  maxPoints: number;
  requirement?: string;
  scoringMethod: "AUTO_AGGREGATE" | "MANUAL_CONFIRM" | "EXPERT_REVIEW" | "OTHER";
  dueDate?: string;
  displayOrder: number;
  status: "DRAFT" | "PUBLISHED" | "CLOSED";
}

export interface TaskAssignment {
  id: number;
  taskId: number;
  orgUnitId: number; // đơn vị nhận
  assignedByOrgUnitId: number; // đơn vị giao
  parentAssignmentId: number | null;
  dueDate: string;
  progressStatus: "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED" | "OVERDUE";
  confirmStatus: "PENDING" | "CONFIRMED" | "NEEDS_INFO" | "REJECTED";
  completionRate: number;
  note?: string;
  assignedAt: string;
  confirmedAt?: string;
}

export interface AssignmentTarget {
  id: number;
  taskAssignmentId: number;
  taskMetricId: number;
  targetValue: number;
  achievedValue: number;
}

export interface TaskResult {
  id: number;
  taskAssignmentId: number;
  assignmentTargetId: number | null;
  reportedValue: number;
  reportNote?: string;
  dataSource: "MANUAL" | "AUTO_AGGREGATE";
  reportedByAccountId: number;
  reportedAt: string;
}

export interface AssignmentReview {
  id: number;
  taskAssignmentId: number;
  reviewerAccountId: number;
  action: "CONFIRM" | "REQUEST_INFO" | "REJECT";
  note?: string;
  reviewedAt: string;
}

export interface Score {
  id: number;
  criteriaSetId: number;
  taskId: number;
  /** Chấm chi tiết theo điều kiện (TaskMetric) — null/undefined = chấm cả tiêu chí */
  metricId?: number | null;
  orgUnitId: number;
  points: number;
  maxPoints: number;
  scoringMethod: string;
  note?: string;
  scoredByAccountId: number | null; // null = hệ thống tự chấm
  scoredAt: string;
}

/* ============ 3.4. Xuất bản ============ */

export interface PublishedPost {
  id: number;
  activityId: number | null;
  slug: string;
  title: string;
  excerpt: string;
  /** Văn bản thuần (máy chủ rút từ contentDoc) — bài cũ: Markdown rút gọn */
  content: string;
  /** Nội dung có định dạng (Tiptap JSON, src/lib/editor/schema.ts) — có thì hiển thị theo đây */
  contentDoc?: import("@tiptap/core").JSONContent | null;
  coverSeed: number;
  /** Ảnh bìa thật — đường dẫn /uploads/... trên máy chủ (dữ liệu cũ có thể là link ngoài), ưu tiên hơn coverSeed */
  coverDataUrl?: string;
  /** Cột cũ cover_url — không còn ghi mới, chỉ đọc để tương thích */
  coverUrl?: string;
  subtitle?: string;
  seoTitle?: string;
  seoKeywords?: string;
  imageCaption?: string;
  postAttributes?: string[];
  relatedPosts?: string[];
  relatedTopics?: string[];
  internalNotes?: string;
  status: "DRAFT" | "SCHEDULED" | "PUBLISHED" | "UNPUBLISHED";
  isFeatured: boolean;
  publishedAt?: string;
  viewCount: number;
  authorOrgUnitName: string;
  editorAccountId: number;
  /** Đóng góp từ cộng đồng (Đoàn viên) — id tài khoản người gửi bài */
  contributorAccountId?: number;
  categoryNames: string[];
  metaDescription?: string;
  /** Đường dẫn bài gốc khi nhập tin từ link (Facebook / báo điện tử) */
  sourceUrl?: string;
  createdAt: string;
}

/* ============ 3.5. Xếp hạng & Báo cáo ============ */

export interface RankingSnapshot {
  id: number;
  name: string;
  criteriaSetId: number | null;
  scopeOrgUnitId: number;
  rankedOrgLevel: number;
  rankingType: "BY_SCORE" | "BY_TASK_RESULT" | "BY_ACTIVITY_COUNT";
  periodType: "MONTH" | "QUARTER" | "YEAR" | "CUSTOM";
  periodStart: string;
  periodEnd: string;
  totalUnits: number;
  generatedAt: string;
  generatedByAccountId: number;
  status: "DRAFT" | "FINALIZED";
}

export interface RankingEntry {
  id: number;
  snapshotId: number;
  orgUnitId: number;
  rankPosition: number;
  totalScore: number;
  completionRate: number;
  completedTasks: number;
  totalTasks: number;
  activityCount: number;
}

export interface Report {
  id: number;
  orgUnitId: number;
  title: string;
  reportType: "MONTHLY" | "QUARTERLY" | "ANNUAL" | "CUSTOM";
  periodYear: number;
  periodNumber?: number;
  periodStart: string;
  periodEnd: string;
  content?: string;
  aiDraftContent?: string;
  aiModel?: string;
  aiGeneratedAt?: string;
  status: "DRAFT" | "FINALIZED";
  createdAt: string;
  exports: ReportExport[];
}

export interface ReportExport {
  id: number;
  reportId: number;
  exportFormat: "DOCX" | "PDF" | "XLSX";
  exportedAt: string;
}

/* ============ 3.6. Văn bản & Thông báo ============ */

export interface DocumentRecord {
  id: number;
  docNumber: string;
  title: string;
  summary: string;
  documentCategoryId: number;
  issuingOrgUnitId: number;
  issuedDate: string;
  effectiveDate?: string;
  recipientScope: "ALL_DESCENDANTS" | "DIRECT_CHILDREN" | "SELECTED";
  status: "DRAFT" | "ISSUED" | "REVOKED";
  createdAt: string;
  fileName?: string;
  fileDataUrl?: string;
}

export interface DocumentRecipient {
  documentId: number;
  orgUnitId: number;
  readAt: string | null;
}

export type NotificationType =
  | "TASK_ASSIGNED" | "TASK_DUE_SOON" | "TASK_OVERDUE"
  | "RESULT_CONFIRMED" | "RESULT_NEEDS_INFO" | "NEW_DOCUMENT"
  | "FEEDBACK_REPLIED" | "FEEDBACK_STATUS" | "POST_PUBLISHED" | "SYSTEM"
  | "FORUM_FLAGGED"
  | "CONTRIBUTION_APPROVED" | "CONTRIBUTION_REJECTED"
  | "PROJECT_APPROVED" | "HS3T_AWARDED";

export interface Notification {
  id: number;
  recipientAccountId: number;
  notificationType: NotificationType;
  title: string;
  message: string;
  refType?: string;
  refId?: number;
  linkUrl?: string;
  isRead: boolean;
  createdAt: string;
}

/* ============ 3.7. Phản ánh ============ */

export interface FeedbackTopic {
  id: number;
  code: string;
  name: string;
  description?: string;
}

export interface Feedback {
  id: number;
  trackingCode: string;
  senderName: string;
  senderEmail: string;
  /** Nếu người gửi đăng nhập — liên kết để hiển thị "Phản ánh của tôi" trong trang Tài khoản */
  senderAccountId?: number;
  senderPhone?: string;
  senderOrgText?: string;
  senderCommuneUnion?: string;
  senderProvinceUnion?: string;
  feedbackTopicId: number;
  title: string;
  content: string;
  evidenceNames?: string[];
  status: "NEW" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  assignedAccountId?: number;
  submittedAt: string;
}

export interface FeedbackMessage {
  id: number;
  feedbackId: number;
  senderType: "CITIZEN" | "STAFF";
  senderName: string;
  content: string;
  isInternalNote: boolean;
  sentAt: string;
}

/** Email hệ thống đã gửi cho người gửi phản ánh (giả lập SMTP trong prototype) */
export interface EmailLog {
  id: number;
  feedbackId: number;
  to: string; // email người gửi
  subject: string;
  body: string;
  kind: "REPLY" | "RESULT"; // phản hồi trung gian / kết quả xử lý
  sentByAccountId: number;
  /** Trạng thái gửi SMTP thật — undefined = email mô phỏng/seed, chưa đi qua SMTP */
  delivery?: "PENDING" | "SENT" | "FAILED";
  sentAt: string;
}

/* ============ Điểm danh hoạt động ============ */

export interface Attendance {
  id: number;
  activityId: number;
  memberName: string;
  memberClass?: string;
  orgUnitId: number;
  checkedInAt: string;
}

/* ============ Sự kiện trực tiếp (mô phỏng realtime) ============ */

export type LiveEventType =
  | "ACTIVITY_SUBMITTED" | "ACTIVITY_CONFIRMED" | "TASK_RESULT"
  | "TASK_ASSIGNED" | "ATTENDANCE" | "REPORT_CREATED" | "FEEDBACK_NEW";

export interface LiveEvent {
  id: number;
  orgUnitId: number;
  eventType: LiveEventType;
  title: string;
  createdAt: string;
}

/* ============ 3.8. Tài nguyên & Hệ thống ============ */

export interface ResourceType {
  id: number;
  code: string;
  name: string;
  /** Tên ngắn gọn hiển thị tab/label khi name quá dài */
  short?: string;
}

/** Một tệp của tài nguyên — url là đường dẫn /uploads/tai-nguyen/... trên máy chủ */
export interface ResourceAttachment {
  name: string;
  url: string;
  sizeKb: number;
  mime?: string;
}

export interface Resource {
  id: number;
  resourceTypeId: number;
  title: string;
  description: string;
  /** Tên tệp chính (= tệp đầu của attachments) */
  fileName: string;
  /** Tổng dung lượng mọi tệp (KB) */
  fileSizeKb: number;
  isPublic: boolean;
  downloadCount: number;
  publishedByOrgUnitId: number;
  /** Ngày công bố — clip nhúng YouTube không có ngày ban hành ảo thì để trống */
  publishedAt?: string;
  /** Tài nguyên do Đoàn viên đóng góp — id tài khoản chờ Ban TNTH duyệt */
  submittedByAccountId?: number;
  /** Link YouTube (watch hoặc embed videoseries) — tài nguyên xem trực tuyến thay vì tải file */
  videoUrl?: string;
  /** Đường dẫn /uploads/... của tệp chính (không còn base64) */
  fileDataUrl?: string;
  /** Mọi tệp của tài nguyên (≤ 10); rỗng với dữ liệu cũ → dùng resourceFiles() để suy từ fileName/fileDataUrl */
  attachments?: ResourceAttachment[];
  /** Tên người đóng góp, hiển thị công khai ("Đóng góp bởi …") */
  contributorName?: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
}

export interface SystemSetting {
  settingKey: string;
  value: string;
  valueType: "STRING" | "NUMBER" | "BOOLEAN" | "JSON";
  groupName: string;
  description: string;
}

export interface ContentCategory {
  id: number;
  code: string;
  name: string;
  parentId?: number | null;
  description?: string;
}

export interface DocumentCategory {
  id: number;
  code: string;
  name: string;
}

/* ============ 3.9. Diễn đàn ẩn danh ============ */

/** Kết quả kiểm duyệt AI (API /api/ai/kiem-duyet hoặc fallback quy tắc cục bộ) */
export interface ModerationResult {
  verdict: "CLEAN" | "FLAGGED";
  reason?: string;
  model?: string;
}

/** Ảnh/video đính kèm diễn đàn — base64 dataUrl (ảnh ≤2MB × 4, video ≤15MB × 1) */
export interface ForumMedia {
  kind: "image" | "video";
  /** Đường dẫn /uploads/dien-dan/... trên máy chủ (tên trường giữ nguyên để tương thích dữ liệu cũ) */
  dataUrl: string;
  name?: string;
}

export interface ForumThread {
  id: number;
  alias: string; // "Bằng Lăng Tim Xanh #2481" — sinh cứng lúc tạo, KHÔNG random lúc render
  authorAccountId: number; // RIÊNG TƯ — khách / đoàn viên nhận null nếu không phải bài của mình
  title: string;
  content: string;
  topic?: string;
  media?: ForumMedia[];
  status: "PUBLISHED" | "HIDDEN"; // chờ duyệt = FLAGGED && !moderatedByAccountId
  /** Khách / đoàn viên chỉ nhận [id của mình] nếu đã thích, ngược lại [] — đếm bằng likeCount */
  likedByAccountIds: number[];
  /** Tổng lượt thích do máy chủ đếm (dòng đã che); thiếu thì dùng likedByAccountIds.length */
  likeCount?: number;
  aiVerdict: "CLEAN" | "FLAGGED";
  aiReason?: string;
  aiModel?: string;
  moderatedByAccountId?: number;
  moderatedAt?: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface ForumComment {
  id: number;
  threadId: number;
  alias: string;
  authorAccountId: number;
  content: string;
  media?: ForumMedia[];
  status: "PUBLISHED" | "PENDING_REVIEW" | "REJECTED";
  likedByAccountIds: number[];
  /** Tổng lượt thích do máy chủ đếm (dòng đã che); thiếu thì dùng likedByAccountIds.length */
  likeCount?: number;
  aiVerdict: "CLEAN" | "FLAGGED";
  aiReason?: string;
  aiModel?: string;
  moderatedByAccountId?: number;
  moderatedAt?: string;
  createdAt: string;
}

/* ============ v12 — Đóng góp cộng đồng & chương trình ============ */

/** Loại đóng góp — quy đổi điểm thưởng cho Đoàn viên */
export type ContributionKind = "POST" | "RESOURCE" | "PROJECT" | "HS3T";

export const CONTRIBUTION_POINTS: Record<ContributionKind, number> = {
  POST: 15,
  RESOURCE: 10,
  PROJECT: 20,
  HS3T: 30,
};

/** Nhật ký cộng điểm đóng góp của Đoàn viên */
export interface ContributionLog {
  id: number;
  accountId: number;
  kind: ContributionKind;
  refId: number;
  refTitle: string;
  points: number;
  createdAt: string;
}

/** Bài viết chuyên mục do Đoàn viên đóng góp — qua AI kiểm duyệt rồi Ban TNTH duyệt đăng */
export interface MemberContribution {
  id: number;
  contributorAccountId: number;
  categoryTag: string;
  title: string;
  excerpt: string;
  content: string;
  coverDataUrl?: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  aiVerdict: "CLEAN" | "FLAGGED";
  aiReason?: string;
  aiModel?: string;
  moderatedByAccountId?: number;
  moderatedAt?: string;
  rejectionReason?: string;
  /** Slug bài PublishedPost sau khi được duyệt đăng */
  postSlug?: string;
  createdAt: string;
}

/** Danh bạ Đoàn trường — thông tin liên hệ + điểm mạnh từng đơn vị (upsert theo orgUnitId) */
export interface OrgDirectory {
  id: number;
  orgUnitId: number; // unique
  secretaryName: string;
  secretaryPhone: string;
  email: string;
  achievements: string;
  strengths: string;
  academicResources: string;
  clubs: string;
  updatedAt: string;
  updatedByAccountId: number;
}

/** Lĩnh vực hoạt động của dự án tình nguyện */
export type VolunteerProjectField =
  | "MOI_TRUONG"
  | "GIAO_DUC"
  | "AN_SINH"
  | "Y_TE"
  | "VAN_HOA"
  | "KHAC";

/** Giai đoạn triển khai trong ngân hàng dự án */
export type VolunteerProjectPhase =
  | "DANG_TUYEN"
  | "DANG_TRIEN_KHAI"
  | "HOAN_THANH";

/** Một giai đoạn triển khai của dự án tình nguyện (tự khai): mốc thời gian + nội dung chính */
export interface VolunteerProjectPhaseEntry {
  /** Mốc thời gian, VD: "06/2026 — 07/2026" */
  at: string;
  /** Nội dung chính thực hiện trong giai đoạn */
  content: string;
}

/** Dự án tình nguyện "Mỗi trường THPT — 01 dự án" — đơn vị tự khai, đăng trong ngân hàng dự án */
export interface VolunteerProject {
  id: number;
  orgUnitId?: number;
  schoolName: string;
  /** Email người gửi xác thực qua Google (nếu nộp bài không dùng tài khoản nội bộ) */
  submitterEmail?: string;
  province: string;
  /** Xã / phường nơi thực hiện dự án */
  ward?: string;
  projectName: string;
  /** Ý nghĩa dự án */
  summary: string;
  /** Mục tiêu dự án */
  objectives?: string;
  /** Thời gian thực hiện, VD: "06/2026 — 08/2026" */
  timeframe?: string;
  beneficiaries: string;
  participants: number;
  status: "PENDING" | "APPROVED" | "REJECTED";
  submittedByAccountId?: number;
  /** Lĩnh vực hoạt động */
  field: VolunteerProjectField;
  /** Giai đoạn: đang tuyển thành viên / đang triển khai / hoàn thành */
  phase: VolunteerProjectPhase;
  /** Kết quả bước đầu (đơn vị tự khai) */
  initialResults?: string;
  /** Định hướng phát triển dự án */
  direction?: string;
  /** Các giai đoạn triển khai của dự án */
  phases?: VolunteerProjectPhaseEntry[];
  /** Kênh liên hệ của dự án (tùy chọn, hiển thị công khai) */
  contactEmail?: string;
  contactPhone?: string;
  /** Link fanpage / nhóm Facebook của dự án */
  contactFacebook?: string;
  /** Website / trang thông tin của dự án */
  contactWebsite?: string;
  aiVerdict?: "CLEAN" | "FLAGGED";
  aiReason?: string;
  moderatedByAccountId?: number;
  moderatedAt?: string;
  rejectionReason?: string;
  /** Legacy: file báo cáo đính kèm từ mẫu cũ (đã bỏ upload từ form tự khai) */
  reportFile?: { name: string; dataUrl?: string };
  createdAt: string;
}

/** Đoàn viên đăng ký tham gia dự án tình nguyện trên cổng */
export interface VolunteerProjectParticipant {
  id: number;
  projectId: number;
  accountId?: number;
  email: string;
  fullName: string;
  phone?: string;
  schoolName?: string;
  note?: string;
  status: "REGISTERED" | "CONFIRMED" | "CANCELLED";
  createdAt: string;
}

/* ============ v12 — Thi trực tuyến ============ */

export type QuizDifficulty = "EASY" | "MEDIUM" | "HARD";

/** 7 dạng câu hỏi — MCQ 1/n đáp án, đúng-sai, điền khuyết, 2 loại tự luận, tải file */
export type QuizQuestionType =
  | "MCQ_SINGLE" | "MCQ_MULTI" | "TRUE_FALSE" | "FILL"
  | "SHORT_ANSWER" | "LONG_ANSWER" | "FILE_UPLOAD";

export interface QuizQuestion {
  id: number;
  topic: string;
  difficulty: QuizDifficulty;
  type: QuizQuestionType;
  stem: string;
  options?: string[];
  /** Đáp án đúng (MCQ/Đúng-sai) — index vào options */
  correctIndexes?: number[];
  /** Đáp án đúng dạng chữ (FILL) */
  correctText?: string;
  points: number;
}

export interface QuizExam {
  id: number;
  code: string; // KT-2026-XXX
  title: string;
  description?: string;
  durationMinutes: number;
  questionIds: number[];
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  /** Adaptive: đúng → câu khó hơn, sai → câu dễ hơn */
  adaptive: boolean;
  /** Chuyên mục đề thi — rỗng/không có = tất cả chuyên mục trong ngân hàng */
  topics?: string[];
  status: "DRAFT" | "OPEN" | "CLOSED";
  createdByAccountId: number;
  createdAt: string;
}

export interface QuizAnswer {
  selected?: number[];
  text?: string;
  fileName?: string;
}

/** Lộ trình adaptive: từng bước thí sinh gặp câu nào, trả đúng/sai */
export interface AdaptiveStep {
  questionId: number;
  difficulty: QuizDifficulty;
  correct: boolean;
}

export interface QuizAttempt {
  id: number;
  examId: number;
  /** null/undefined = khách vãng lai không đăng nhập */
  accountId?: number;
  examineeName: string;
  examineeOrgText: string;
  answers: Record<number, QuizAnswer>;
  trail?: AdaptiveStep[];
  autoScore: number;
  maxScore: number;
  /** Điểm do giám khảo chấm phần tự luận */
  manualPoints?: number;
  status: "IN_PROGRESS" | "SUBMITTED" | "GRADED";
  gradedByAccountId?: number;
  startedAt: string;
  submittedAt?: string;
}

/* ============ v12 — Học sinh 3 tốt ============ */

export interface Hs3tProfile {
  id: number;
  code: string; // HS3T-2026-XXXX
  accountId: number;
  studentName: string;
  schoolOrgUnitId: number;
  className?: string;
  /** Cấp danh hiệu đã chốt: XA (xã/phường) | TINH (tỉnh) | TW (trung ương) */
  awardedLevel?: "XA" | "TINH" | "TW";
  awardedAt?: string;
  awardedByAccountId?: number;
  createdAt: string;
}

/**
 * Nhóm tiêu chuẩn HS3T theo Quy chế QĐ 317-QĐ/TWĐTN-TNTH (điều chỉnh TB 630 10/2025):
 * PHONG_TRAO = Đạo đức tốt · HOC_TAP = Học tập tốt · REN_LUYEN = Thể lực tốt · KHAC = Thành tích khác (bổ sung hồ sơ).
 */
export type Hs3tCategory = "HOC_TAP" | "REN_LUYEN" | "PHONG_TRAO" | "KHAC";

/**
 * Điều 5 Quy chế — đơn vị xây dựng tiêu chuẩn riêng phù hợp thực tiễn,
 * KHÔNG được cao hơn chuẩn Trung ương.
 */
export interface Hs3tUnitStandard {
  id: number;
  orgUnitId: number;
  /** true = áp dụng nguyên chuẩn TW; false = đã điều chỉnh theo thực tiễn */
  applyTw: boolean;
  daoDuc?: string;
  hocTap?: string;
  theLuc?: string;
  thanhTichKhac?: string;
  note?: string;
  confirmedByAccountId?: number;
  updatedAt?: string;
}

/** Thành tích hồ sơ 3 tốt — append-only, không xóa */
export interface Hs3tAchievement {
  id: number;
  profileId: number;
  title: string;
  category: Hs3tCategory;
  /** Tiêu chí phụ (1 trong 4 mục của nhóm) */
  sub?: string;
  evidenceNames?: string[];
  achievedAt: string;
  addedByRole: "STUDENT" | "SCHOOL";
  addedByAccountId: number;
  createdAt: string;
}

// ═══════════ Bình chọn "Học sinh 3 tốt tiêu biểu" ═══════════

export type VoteCampaignStatus = "DRAFT" | "LIVE" | "ENDED";

export interface VoteCampaign {
  id: number;
  code: string;
  title: string;
  year: number;
  startsAt: string;
  endsAt: string;
  status: VoteCampaignStatus;
  /** Loại chiến dịch: HS3T (học sinh) | DOAN_TRUONG (hồ sơ trường) */
  kind?: "HS3T" | "DOAN_TRUONG";
  giftNote?: string;
}

export type BinhChonStoryStatus = "PENDING" | "APPROVED" | "REJECTED";

/** Danh hiệu đã đạt — 3 cấp theo góp ý chị Ngọc Anh */
export type HonorLevel = "TRUONG" | "TINH" | "TW_DE_CU";

/** Bài dự thi bình chọn HS3T — list công khai chỉ kèm ảnh thumb */
export interface BinhChonStory {
  id: number;
  campaignId: number;
  studentName: string;
  /** 0 = bài nộp bằng Gmail xác thực, không gắn đơn vị */
  schoolOrgUnitId: number;
  /** Gmail đã xác thực của người nộp (bài nộp không qua tài khoản) */
  submitterEmail?: string;
  schoolName: string;
  provinceName?: string;
  wardName?: string;
  className?: string;
  /** Chức vụ Đoàn - Hội / Ban cán sự (học sinh nhập tự do) */
  position?: string;
  quote?: string;
  story: string;
  /** Ô "Thành tích nổi bật" nhập riêng (b cũ có thể để trống — fallback parse từ story) */
  achievements?: string;
  /** Tên đơn vị học sinh tự nhập (bỏ trống → fallback schoolName từ cây tổ chức) */
  orgDisplayName?: string;
  photoThumbDataUrl: string;
  /** Chỉ endpoint detail (?storyId=N) mới trả ảnh full */
  photoDataUrl?: string;
  /** Thư viện tối đa 3 ảnh kèm caption tự do (chỉ trả ở endpoint detail) */
  gallery?: { dataUrl: string; caption?: string }[];
  /** Minh chứng bằng khen / giấy khen — tối đa 3 tệp PDF (bắt buộc với danh hiệu cấp Trường/Tỉnh) */
  evidenceFiles?: { url: string; name?: string }[];
  voteCount: number;
  approvedAt?: string;
  createdAt: string;
  /** Danh hiệu đã đạt — HS tự khai trong form nộp bài, admin chỉnh được khi duyệt */
  honorLevel?: HonorLevel;
  // Các trường admin / chủ bài
  status?: BinhChonStoryStatus;
  aiVerdict?: "CLEAN" | "FLAGGED";
  aiReason?: string;
  rejectionReason?: string;
  accountUsername?: string;
}

// ═══════════ Đề cử gương mặt nhân tài ═══════════

export type NominationStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface Nomination {
  id: number;
  nomineeName: string;
  nomineePosition?: string;
  orgUnitId: number;
  orgUnitName?: string;
  provinceName?: string;
  field: string;
  quote?: string;
  achievements: string;
  evidenceThumbDataUrl: string;
  /** Chỉ endpoint detail (?id=N) mới trả ảnh full */
  evidenceDataUrl?: string;
  submitterAccountId?: number;
  submitterUsername?: string;
  aiVerdict?: "CLEAN" | "FLAGGED";
  aiReason?: string;
  aiModel?: string;
  status?: NominationStatus;
  rejectionReason?: string;
  reviewedByAccountId?: number;
  reviewedAt?: string;
  createdAt: string;
  updatedAt?: string;
}

// ═══════════ Bình chọn hồ sơ Đoàn trường ═══════════

export interface UnitStory {
  id: number;
  campaignId: number;
  orgUnitId: number;
  schoolName: string;
  provinceName?: string;
  title: string;
  intro: string;
  achievements?: string;
  photoThumbDataUrl: string;
  photoDataUrl?: string;
  voteCount: number;
  status?: "PENDING" | "APPROVED" | "REJECTED";
  aiVerdict?: "CLEAN" | "FLAGGED";
  aiReason?: string;
  rejectionReason?: string;
  approvedAt?: string;
  createdAt: string;
  accountUsername?: string;
}

// ═══════════ Khảo sát xã hội ═══════════

export type SurveyStatus = "DRAFT" | "LIVE" | "ENDED";
export type SurveyQuestionType = "SINGLE" | "MULTI" | "TEXT";

export interface SurveyQuestion {
  id: string;
  text: string;
  type: SurveyQuestionType;
  options?: string[];
  required?: boolean;
}

export interface Survey {
  id: number;
  code: string;
  title: string;
  description?: string;
  status: SurveyStatus;
  startsAt?: string;
  endsAt?: string;
  questions: SurveyQuestion[];
  responseCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SurveyAnswer {
  questionId: string;
  value: string | string[];
}

export interface SurveyResponse {
  id: number;
  surveyId: number;
  accountId?: number;
  guestToken?: string;
  answers: SurveyAnswer[];
  submittedAt: string;
}

export interface SurveyTally {
  questionId: string;
  optionCounts: Record<string, number>;
  textResponses: string[];
  totalAnswered: number;
}
