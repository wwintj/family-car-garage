export const MAINTENANCE_ACTIONS = [
  "REPLACE",
  "INSPECT",
  "TOP_UP",
  "OTHER",
] as const;
export type MaintenanceActionName = (typeof MAINTENANCE_ACTIONS)[number];

export const MAINTENANCE_RULE_KINDS = ["INTERVAL", "CONDITION", "CBS"] as const;
export type MaintenanceRuleKindName = (typeof MAINTENANCE_RULE_KINDS)[number];

export const MAINTENANCE_RULE_CATEGORIES = [
  "MANUFACTURER",
  "CUSTOM",
  "MODIFICATION",
] as const;
export type MaintenanceRuleCategoryName =
  (typeof MAINTENANCE_RULE_CATEGORIES)[number];

export const MAINTENANCE_EVENT_KINDS = [
  "REPLACE",
  "INSPECT",
  "TOP_UP",
  "OTHER",
  "BASELINE",
] as const;
export type MaintenanceEventKindName = (typeof MAINTENANCE_EVENT_KINDS)[number];

export const MAINTENANCE_DATE_PRECISIONS = [
  "DAY",
  "MONTH",
  "YEAR",
  "UNKNOWN",
] as const;
export type MaintenanceDatePrecisionName =
  (typeof MAINTENANCE_DATE_PRECISIONS)[number];

export const MAINTENANCE_ACTION_LABELS: Record<MaintenanceActionName, string> =
  {
    REPLACE: "更换",
    INSPECT: "检查",
    TOP_UP: "补充",
    OTHER: "其他",
  };

export const MAINTENANCE_RULE_KIND_LABELS: Record<
  MaintenanceRuleKindName,
  string
> = {
  INTERVAL: "按周期",
  CONDITION: "按状态检查",
  CBS: "厂家 CBS 提示",
};

export const MAINTENANCE_RULE_CATEGORY_LABELS: Record<
  MaintenanceRuleCategoryName,
  string
> = {
  MANUFACTURER: "厂家规则",
  CUSTOM: "自定义",
  MODIFICATION: "改装件",
};

export const MAINTENANCE_EVENT_KIND_LABELS: Record<
  MaintenanceEventKindName,
  string
> = {
  REPLACE: "更换",
  INSPECT: "检查",
  TOP_UP: "补充",
  OTHER: "其他",
  BASELINE: "起算点",
};

export const MAINTENANCE_DATE_PRECISION_LABELS: Record<
  MaintenanceDatePrecisionName,
  string
> = {
  DAY: "精确到日",
  MONTH: "只知道月份",
  YEAR: "只知道年份",
  UNKNOWN: "日期未知",
};

/** Within this many days of the due date a plan is "due soon". */
export const DUE_SOON_DAYS = 30;
/** Within this many km (capped at 10% of the interval) a plan is "due soon". */
export const DUE_SOON_KM = 1000;
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_CHARS = 200_000;

export type PlanStatus =
  | "OVERDUE"
  | "DUE_SOON"
  | "OK"
  | "NEEDS_BASELINE"
  | "INDETERMINATE"
  | "AWAITING_CBS"
  | "CONDITION"
  | "INACTIVE";

export const PLAN_STATUS_LABELS: Record<PlanStatus, string> = {
  OVERDUE: "已到期",
  DUE_SOON: "即将到期",
  OK: "正常",
  NEEDS_BASELINE: "待确认",
  INDETERMINATE: "待确认",
  AWAITING_CBS: "等待车辆更新 CBS",
  CONDITION: "按状态检查",
  INACTIVE: "已停用",
};

/** Badge tone of each plan status (shared by client and server components). */
export const PLAN_STATUS_TONE: Record<
  PlanStatus,
  "danger" | "primary" | "success" | "neutral"
> = {
  OVERDUE: "danger",
  DUE_SOON: "primary",
  OK: "success",
  NEEDS_BASELINE: "neutral",
  INDETERMINATE: "neutral",
  AWAITING_CBS: "neutral",
  CONDITION: "neutral",
  INACTIVE: "neutral",
};

export type DirectionStatus = "OVERDUE" | "DUE_SOON" | "OK";

export type MileageUnavailableReason =
  "NO_BASELINE_KM" | "NO_CURRENT" | "ODOMETER_CONFLICT" | "ODOMETER_RESET";

export const MILEAGE_UNAVAILABLE_LABELS: Record<
  MileageUnavailableReason,
  string
> = {
  NO_BASELINE_KM: "上次记录没有里程",
  NO_CURRENT: "还没有当前里程",
  ODOMETER_CONFLICT: "里程记录有冲突，待确认",
  ODOMETER_RESET: "之后更换过仪表，里程待确认",
};

export type MaintenanceRuleVersionDto = {
  id: string;
  versionNumber: number;
  itemName: string;
  action: MaintenanceActionName;
  kind: MaintenanceRuleKindName;
  category: MaintenanceRuleCategoryName;
  firstIntervalKm: number | null;
  firstIntervalMonths: number | null;
  intervalKm: number | null;
  intervalMonths: number | null;
  condition: string | null;
  notes: string | null;
  isActive: boolean;
  changeReason: string | null;
  reminderDays: string;
  reminderKm: string;
  createdAt: string;
  createdByName: string;
};

export type MaintenanceEventVersionDto = {
  id: string;
  versionNumber: number;
  kind: MaintenanceEventKindName;
  performedOn: string | null;
  datePrecision: MaintenanceDatePrecisionName;
  odometerKm: string | null;
  notes: string | null;
  isVoided: boolean;
  correctionReason: string | null;
  createdAt: string;
  createdByName: string;
};

export type MaintenanceEventDto = {
  id: string;
  ruleId: string;
  serviceRecord: { id: string; title: string } | null;
  current: MaintenanceEventVersionDto;
  history: MaintenanceEventVersionDto[];
};

export type MaintenanceCbsReadingDto = {
  id: string;
  observedOn: string;
  dueOn: string | null;
  remainingKm: number | null;
  odometerKm: string | null;
  notes: string | null;
  createdAt: string;
  createdByName: string;
};

export type PlanBaselineDto = {
  eventId: string;
  kind: MaintenanceEventKindName;
  performedOn: string | null;
  datePrecision: MaintenanceDatePrecisionName;
  odometerKm: string | null;
};

export type MaintenancePlanDto = {
  status: PlanStatus;
  basis: "FIRST" | "REGULAR" | "CBS" | null;
  baseline: PlanBaselineDto | null;
  cbsReadingId: string | null;
  dueDate: string | null;
  dueDateEstimated: boolean;
  daysRemaining: number | null;
  dateStatus: DirectionStatus | null;
  dateUnavailable: "UNKNOWN_DATE" | null;
  dueKm: string | null;
  kmRemaining: string | null;
  kmStatus: DirectionStatus | null;
  kmUnavailable: MileageUnavailableReason | null;
  firstTrigger: "DATE" | "MILEAGE" | null;
};

export type MaintenanceRuleDto = {
  id: string;
  ruleDraftId: string | null;
  source: {
    documentTitle: string;
    pageNumber: number | null;
    trustLevel: string;
  } | null;
  current: MaintenanceRuleVersionDto;
  history: MaintenanceRuleVersionDto[];
  plan: MaintenancePlanDto;
  hasConflict: boolean;
  events: MaintenanceEventDto[];
  cbsReadings: MaintenanceCbsReadingDto[];
};

export type MaintenancePageDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  today: string;
  currentOdometer: { km: string; observedAt: string } | null;
  odometerConflict: boolean;
  canManage: boolean;
  canRecord: boolean;
  rules: MaintenanceRuleDto[];
  /** Confirmed M4 drafts that do not have a rule yet (admins only). */
  confirmedDrafts: {
    id: string;
    itemName: string;
    action: string;
    firstIntervalKm: number | null;
    firstIntervalMonths: number | null;
    intervalKm: number | null;
    intervalMonths: number | null;
    condition: string | null;
    notes: string | null;
  }[];
  serviceRecords: {
    id: string;
    title: string;
    occurredOn: string;
    odometerKm: string | null;
  }[];
};

export type ImportPreviewRow = {
  line: number;
  itemName: string;
  ruleId: string | null;
  kind: MaintenanceEventKindName | null;
  performedOn: string | null;
  datePrecision: MaintenanceDatePrecisionName | null;
  odometerKm: string | null;
  notes: string | null;
  errors: string[];
  duplicate: boolean;
};

export type ImportPreviewDto = {
  rows: ImportPreviewRow[];
  errorCount: number;
  duplicateCount: number;
  importableCount: number;
  /** More than MAX_IMPORT_ROWS data rows: nothing was parsed. */
  tooManyRows: boolean;
};
