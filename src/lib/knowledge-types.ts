/**
 * M4 knowledge base: constants, labels and DTOs shared by server and client.
 * DTOs carry only plain strings and numbers (no Prisma objects).
 */

export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;
/** Text files are decoded and parsed in memory, so they get a lower cap. */
export const MAX_TEXT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_PASTED_TEXT_CHARS = 200_000;
export const MIN_SEARCH_QUERY_CHARS = 2;
export const MAX_SEARCH_QUERY_CHARS = 100;
export const MAX_AI_EXTRACTION_CHARS = 12_000;
export const MAX_AI_EXTRACTION_CHUNKS = 20;

export const ATTACHMENT_TYPES = {
  "application/pdf": { label: "PDF", inline: true, parse: "pdf" },
  "image/jpeg": { label: "JPEG 图片", inline: true, parse: null },
  "image/png": { label: "PNG 图片", inline: true, parse: null },
  "image/webp": { label: "WebP 图片", inline: true, parse: null },
  "text/plain": { label: "文本", inline: true, parse: "text" },
  "text/markdown": { label: "Markdown", inline: true, parse: "text" },
} as const;

export type AttachmentMimeType = keyof typeof ATTACHMENT_TYPES;

export function isAttachmentMimeType(
  value: string,
): value is AttachmentMimeType {
  return Object.hasOwn(ATTACHMENT_TYPES, value);
}

export const DOCUMENT_CATEGORIES = [
  "OWNER_MANUAL",
  "MAINTENANCE_MANUAL",
  "WARRANTY",
  "TECHNICAL_BULLETIN",
  "PARTS_CATALOG",
  "OTHER",
] as const;
export type DocumentCategoryName = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategoryName, string> = {
  OWNER_MANUAL: "用户手册",
  MAINTENANCE_MANUAL: "保养手册",
  WARRANTY: "保修条款",
  TECHNICAL_BULLETIN: "技术公告",
  PARTS_CATALOG: "零件目录",
  OTHER: "其他资料",
};

export const TRUST_LEVELS = [
  "OFFICIAL",
  "THIRD_PARTY",
  "USER_EXPERIENCE",
] as const;
export type TrustLevelName = (typeof TRUST_LEVELS)[number];

export const TRUST_LEVEL_LABELS: Record<TrustLevelName, string> = {
  OFFICIAL: "官方依据",
  THIRD_PARTY: "第三方参考",
  USER_EXPERIENCE: "用户经验",
};

export type ParseStatusName = "PENDING" | "PARSED" | "FAILED" | "UNSUPPORTED";

export const PARSE_STATUS_LABELS: Record<ParseStatusName, string> = {
  PENDING: "等待解析",
  PARSED: "已解析",
  FAILED: "解析失败",
  UNSUPPORTED: "不解析（仅保存）",
};

export const PARSE_ERROR_LABELS: Record<string, string> = {
  FILE_MISSING: "文件缺失",
  INVALID_TEXT: "不是有效的 UTF-8 文本",
  PDF_INVALID: "PDF 无法打开（可能已损坏或加密）",
  PDF_TOO_MANY_PAGES: "PDF 页数超过上限（1000 页）",
  PDF_TOO_MUCH_TEXT: "文字内容超过上限",
  PDF_TIMEOUT: "解析超时",
  PDF_WORKER_FAILED: "解析进程异常退出",
  NO_TEXT: "没有可提取的文字（可能是扫描件，需要 OCR）",
  PARSER_BUSY: "正在解析其他文件，请稍后重试",
};

export const RULE_DRAFT_ACTIONS = ["REPLACE", "INSPECT", "OTHER"] as const;
export type RuleDraftActionName = (typeof RULE_DRAFT_ACTIONS)[number];

export const RULE_DRAFT_ACTION_LABELS: Record<RuleDraftActionName, string> = {
  REPLACE: "更换",
  INSPECT: "检查",
  OTHER: "其他",
};

export type RuleDraftStatusName = "PENDING_REVIEW" | "CONFIRMED" | "REJECTED";

export const RULE_DRAFT_STATUS_LABELS: Record<RuleDraftStatusName, string> = {
  PENDING_REVIEW: "待审核",
  CONFIRMED: "已确认（M5 起生效）",
  REJECTED: "已驳回",
};

export type AttachmentDto = {
  id: string;
  originalName: string;
  mimeType: string;
  typeLabel: string;
  sizeBytes: number;
  sha256: string;
  status: "PENDING" | "ACTIVE" | "FAILED" | "ARCHIVED";
  createdAt: string;
  uploadedByName: string;
  inline: boolean;
  usedByDocument: boolean;
};

export type DocumentVersionDto = {
  id: string;
  versionNumber: number;
  versionLabel: string | null;
  publishedOn: string | null;
  retrievedOn: string | null;
  confirmedOn: string | null;
  attachmentId: string;
  attachmentName: string;
  attachmentMimeType: string;
  parseStatus: ParseStatusName;
  parseError: string | null;
  pageCount: number | null;
  chunkCount: number;
  createdAt: string;
  createdByName: string;
};

export type DocumentSummaryDto = {
  id: string;
  title: string;
  category: DocumentCategoryName;
  trustLevel: TrustLevelName;
  region: string | null;
  applicability: string | null;
  officialUrl: string | null;
  notes: string | null;
  isArchived: boolean;
  latestVersion: DocumentVersionDto | null;
  versionCount: number;
  updatedAt: string;
};

export type DocumentChunkDto = {
  id: string;
  ordinal: number;
  pageNumber: number | null;
  sectionTitle: string | null;
  text: string;
};

export type SourceReferenceDto = {
  id: string;
  documentId: string;
  documentTitle: string;
  versionNumber: number;
  trustLevel: TrustLevelName;
  pageNumber: number | null;
  excerpt: string | null;
};

export type RuleDraftDto = {
  id: string;
  itemName: string;
  action: RuleDraftActionName;
  firstIntervalKm: number | null;
  firstIntervalMonths: number | null;
  intervalKm: number | null;
  intervalMonths: number | null;
  condition: string | null;
  notes: string | null;
  origin: "MANUAL" | "AI";
  status: RuleDraftStatusName;
  createdAt: string;
  createdByName: string;
  reviewedAt: string | null;
  reviewedByName: string | null;
  reviewNote: string | null;
  sources: SourceReferenceDto[];
};

export type VehicleKnowledgePageDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  canManage: boolean;
  canUpload: boolean;
  attachments: AttachmentDto[];
  documents: DocumentSummaryDto[];
  ruleDrafts: RuleDraftDto[];
  discovery: DocumentDiscoveryStatusDto[];
};

export type DocumentPageDto = {
  vehicle: { id: string; name: string };
  canManage: boolean;
  document: DocumentSummaryDto;
  versions: DocumentVersionDto[];
  /** The latest parsed version, whose chunks are shown below. */
  chunksVersion: { id: string; versionNumber: number } | null;
  /** Chunks of the latest parsed version, for browsing and AI extraction. */
  chunks: DocumentChunkDto[];
  ruleDrafts: RuleDraftDto[];
  activeAttachments: { id: string; originalName: string; mimeType: string }[];
};

export type KnowledgeSearchHitDto = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  trustLevel: TrustLevelName;
  category: DocumentCategoryName;
  vehicleId: string;
  vehicleName: string;
  versionNumber: number;
  pageNumber: number | null;
  sectionTitle: string | null;
  snippet: string;
};

export type DocumentDiscoveryStatusDto = {
  id: string;
  label: string;
  available: false;
  reason: string;
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
