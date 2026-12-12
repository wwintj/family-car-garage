// M9 modification projects: shared types and labels. No React, no server
// imports, so server and client components can both use it.

export const MAX_CANDIDATES = 20;

export const MODIFICATION_STATUS_LABELS = {
  IDEA: "想法",
  PLANNED: "已计划",
  IN_PROGRESS: "进行中",
  COMPLETED: "已完成",
  REVERTED: "已恢复原厂",
  CANCELLED: "已取消",
} as const;
export type ModificationStatusName = keyof typeof MODIFICATION_STATUS_LABELS;
export const MODIFICATION_STATUSES = Object.keys(
  MODIFICATION_STATUS_LABELS,
) as ModificationStatusName[];

export const MODIFICATION_IMPACT_LABELS = {
  UNKNOWN: "未知",
  TO_VERIFY: "待核实",
  NO_IMPACT: "已核实无影响",
  AFFECTED: "有影响",
} as const;
export type ModificationImpactName = keyof typeof MODIFICATION_IMPACT_LABELS;
export const MODIFICATION_IMPACTS = Object.keys(
  MODIFICATION_IMPACT_LABELS,
) as ModificationImpactName[];

export const MODIFICATION_LINK_LABELS = {
  SERVICE_RECORD: "维修 / 施工记录",
  INSTALLATION: "安装记录",
  PHOTO_BEFORE: "改装前照片",
  PHOTO_AFTER: "改装后照片",
  ATTACHMENT: "其他附件",
  MAINTENANCE_RULE: "改装件保养规则",
  SPEC_CHANGE: "配置变化",
} as const;
export type ModificationLinkKindName = keyof typeof MODIFICATION_LINK_LABELS;
/** Links a member may add by hand; configuration changes come from the apply action. */
export const MANUAL_LINK_KINDS = [
  "SERVICE_RECORD",
  "INSTALLATION",
  "PHOTO_BEFORE",
  "PHOTO_AFTER",
  "ATTACHMENT",
  "MAINTENANCE_RULE",
] as const satisfies readonly ModificationLinkKindName[];
export type ManualLinkKind = (typeof MANUAL_LINK_KINDS)[number];

export type ModificationCandidate = {
  name: string;
  partId: string | null;
  url: string | null;
  estimate: string | null;
  notes: string | null;
  chosen: boolean;
};

export type ModificationFields = {
  title: string;
  goal: string | null;
  status: ModificationStatusName;
  budget: string | null;
  candidates: ModificationCandidate[];
  compliance: ModificationImpactName;
  complianceNote: string | null;
  warrantyImpact: ModificationImpactName;
  warrantyNote: string | null;
  notes: string | null;
};

export type ModificationSummaryDto = {
  id: string;
  title: string;
  status: ModificationStatusName;
  budget: string | null;
  compliance: ModificationImpactName;
  warrantyImpact: ModificationImpactName;
  updatedAt: string;
  linkCount: number;
};

export type ModificationLinkDto = {
  id: string;
  kind: ModificationLinkKindName;
  label: string;
  href: string | null;
  note: string | null;
  createdAt: string;
  createdByName: string;
  voided: boolean;
  voidReason: string | null;
};

export type ConfigDiffDto = {
  key: string;
  label: string;
  original: string | null;
  current: string | null;
  differs: boolean;
  /** Project that last changed the current value, if any. */
  projectId: string | null;
  projectTitle: string | null;
};

export type ModificationDetailDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  id: string;
  versionNumber: number;
  fields: ModificationFields;
  /** Fit records from the parts catalog for candidates that name a part. */
  candidateFits: Record<string, string>;
  updatedAt: string;
  updatedByName: string;
  history: {
    versionNumber: number;
    status: ModificationStatusName;
    reason: string | null;
    createdAt: string;
    createdByName: string;
  }[];
  links: ModificationLinkDto[];
  canApplyConfig: boolean;
  canVoidLinks: boolean;
  options: {
    serviceRecords: { id: string; label: string }[];
    installations: { id: string; label: string }[];
    attachments: { id: string; label: string }[];
    rules: { id: string; label: string }[];
    parts: { id: string; label: string }[];
    specKeys: {
      key: string;
      label: string;
      units: string[];
      original: string | null;
      originalUnit: string | null;
      current: string | null;
      currentUnit: string | null;
    }[];
  };
};

export type ModificationListDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  projects: ModificationSummaryDto[];
  diff: ConfigDiffDto[];
  parts: { id: string; label: string }[];
};

/**
 * Stored candidates are JSON (MySQL reorders object keys); anything
 * malformed is dropped, and keys always come out in the same order so two
 * lists can be compared as text.
 */
export function readCandidates(value: unknown): ModificationCandidate[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ModificationCandidate[] => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    if (typeof record.name !== "string") return [];
    const text = (key: string) =>
      typeof record[key] === "string" ? (record[key] as string) : null;
    return [
      {
        name: record.name,
        partId: text("partId"),
        url: text("url"),
        estimate: text("estimate"),
        notes: text("notes"),
        chosen: record.chosen === true,
      },
    ];
  });
}

export function emptyModificationFields(): ModificationFields {
  return {
    title: "",
    goal: null,
    status: "IDEA",
    budget: null,
    candidates: [],
    compliance: "UNKNOWN",
    complianceNote: null,
    warrantyImpact: "UNKNOWN",
    warrantyNote: null,
    notes: null,
  };
}
