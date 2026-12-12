/**
 * M11 AI drafts: what the model suggested, before a person confirms it.
 * Every value is a plain string (or null) so the review form can show and
 * edit it; the confirm step validates with the same schema as manual entry.
 */
import type { ExpenseCategoryName } from "@/lib/cost-types";
import type { PartOptionDto, PurchaseChannelName } from "@/lib/inventory-types";

export const AI_DRAFT_KINDS = [
  "ENERGY_RECORD",
  "VEHICLE_EXPENSE",
  "PART_PURCHASE",
  "WORK_ORDER",
] as const;
export type AiDraftKindName = (typeof AI_DRAFT_KINDS)[number];

export const AI_DRAFT_KIND_LABELS: Record<AiDraftKindName, string> = {
  ENERGY_RECORD: "加油 / 充电记录",
  VEHICLE_EXPENSE: "其他费用",
  PART_PURCHASE: "零件采购",
  WORK_ORDER: "维修工单",
};

export const AI_DRAFT_KIND_HINTS: Record<AiDraftKindName, string> = {
  ENERGY_RECORD:
    "例如：今天中午在中石化加了 92 号 45 升，花了 360 元，里程 12345，加满了。",
  VEHICLE_EXPENSE: "例如：12 月 3 日交了交强险 950 元，保期一年。",
  PART_PURCHASE: "商品截图、订单截图，或描述买了什么、多少钱。",
  WORK_ORDER: "4S 店 / 修理厂工单照片，或描述做了哪些项目和费用。",
};

export type AiDraftStatusName =
  "PENDING" | "CONFIRMING" | "CONFIRMED" | "DISCARDED";

export const AI_DRAFT_STATUS_LABELS: Record<AiDraftStatusName, string> = {
  PENDING: "待确认",
  CONFIRMING: "确认中",
  CONFIRMED: "已确认",
  DISCARDED: "已放弃",
};

export const AI_DRAFT_TEXT_MAX = 4000;
export const AI_DRAFT_IMAGE_MAX_BYTES = 4 * 1024 * 1024;
export const AI_DRAFT_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
/** A draft stuck in "confirming" may be retried only after this long. */
export const AI_DRAFT_CONFIRM_STALE_MS = 10 * 60 * 1000;

export type EnergySuggestion = {
  type: "FUEL" | "CHARGING" | null;
  /** Business-local "YYYY-MM-DDTHH:mm". */
  occurredAt: string | null;
  odometerKm: string | null;
  quantity: string | null;
  totalCost: string | null;
  unitPrice: string | null;
  fuelGrade: string | null;
  isFullTank: boolean | null;
  stationName: string | null;
  locationName: string | null;
  chargingSite: "HOME" | "PUBLIC" | "WORKPLACE" | "OTHER" | null;
  chargingMode: "AC" | "DC" | null;
  startSoc: string | null;
  endSoc: string | null;
  durationMinutes: string | null;
  notes: string | null;
};

export type ExpenseSuggestion = {
  category: ExpenseCategoryName | null;
  title: string | null;
  amount: string | null;
  occurredOn: string | null;
  paidOn: string | null;
  coverageStart: string | null;
  coverageEnd: string | null;
  payee: string | null;
  notes: string | null;
};

export type PurchaseLineSuggestion = {
  name: string | null;
  partNumber: string | null;
  brand: string | null;
  quantity: string | null;
  unit: string | null;
  lineTotal: string | null;
};

export type PurchaseSuggestion = {
  purchasedOn: string | null;
  channel: PurchaseChannelName | null;
  channelName: string | null;
  orderNumber: string | null;
  sellerName: string | null;
  shippingFee: string | null;
  total: string | null;
  lines: PurchaseLineSuggestion[];
};

export type WorkOrderItemSuggestion = {
  name: string | null;
  category: "PART" | "CONSUMABLE" | null;
  quantity: string | null;
  unit: string | null;
  totalCost: string | null;
  partNumber: string | null;
  brand: string | null;
};

export type WorkOrderSuggestion = {
  type: "MAINTENANCE" | "REPAIR" | null;
  occurredAt: string | null;
  odometerKm: string | null;
  title: string | null;
  providerName: string | null;
  locationName: string | null;
  orderNumber: string | null;
  laborHours: string | null;
  laborCost: string | null;
  totalCost: string | null;
  description: string | null;
  items: WorkOrderItemSuggestion[];
};

export type AiDraftSuggestion =
  | { kind: "ENERGY_RECORD"; fields: EnergySuggestion }
  | { kind: "VEHICLE_EXPENSE"; fields: ExpenseSuggestion }
  | { kind: "PART_PURCHASE"; fields: PurchaseSuggestion }
  | { kind: "WORK_ORDER"; fields: WorkOrderSuggestion };

export type AiDraftListItemDto = {
  id: string;
  kind: AiDraftKindName;
  source: "TEXT" | "IMAGE";
  status: AiDraftStatusName;
  vehicleId: string;
  vehicleName: string;
  createdByName: string;
  createdAt: string;
  summary: string;
  warningCount: number;
  targetHref: string | null;
};

export type AiDraftPartOptionDto = PartOptionDto;

export type AiDraftDetailDto = AiDraftListItemDto & {
  suggestion: AiDraftSuggestion;
  warnings: string[];
  providerName: string;
  modelLabel: string;
  redactedCount: number;
  attachment: { id: string; name: string } | null;
  confirmStartedAt: string | null;
  canRetryConfirm: boolean;
  canAct: boolean;
  confirmedByName: string | null;
  confirmedAt: string | null;
  /** Catalog parts for purchase lines (a person picks; never auto-matched). */
  partOptions: AiDraftPartOptionDto[];
};

export type AiDraftVehicleOptionDto = {
  id: string;
  name: string;
  images: Array<{ id: string; name: string; createdAt: string }>;
};

export type AiDraftsPageDto = {
  aiReady: {
    text: boolean;
    image: boolean;
    reason: string | null;
  };
  vehicles: AiDraftVehicleOptionDto[];
  drafts: AiDraftListItemDto[];
};

export function draftTargetHref(
  vehicleId: string,
  targetType: string | null,
  targetId: string | null,
): string | null {
  if (!targetType || !targetId) return null;
  switch (targetType) {
    case "EnergyRecord":
      return `/dashboard/vehicles/${vehicleId}/energy/${targetId}`;
    case "VehicleExpense":
      return `/dashboard/vehicles/${vehicleId}/expenses`;
    case "PartPurchase":
      return `/dashboard/parts/purchases`;
    case "WorkOrderDraft":
      return `/dashboard/vehicles/${vehicleId}/work-orders/${targetId}`;
    default:
      return null;
  }
}
