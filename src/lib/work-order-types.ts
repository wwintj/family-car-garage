// M8 work orders: shared types, limits and pure calculations. No React, no
// server imports, so server components and client components can both use it.

import type {
  CoverageKindName,
  CoverageOptionsDto,
} from "@/lib/warranty-types";
import {
  MONEY_SCALE,
  fromUnits,
  stockValue,
  toUnits,
} from "@/lib/inventory-math";

export const WORK_ORDER_MAX_ITEMS = 30;
export const WORK_ORDER_MAX_STOCK_LINES = 30;
export const WORK_ORDER_MAX_UPKEEP = 30;
export const WORK_ORDER_MAX_FILES = 20;
export const WORK_ORDER_MAX_COVERAGE = 30;
/** Serialized draft payload limit (bytes of JSON). */
export const WORK_ORDER_MAX_PAYLOAD_BYTES = 64 * 1024;
export const WORK_ORDER_UNTITLED = "未命名工单";

/** Maintenance completions a work order may record (no baselines). */
export const WORK_ORDER_UPKEEP_KINDS = [
  "REPLACE",
  "INSPECT",
  "TOP_UP",
  "OTHER",
] as const;
export type WorkOrderUpkeepKind = (typeof WORK_ORDER_UPKEEP_KINDS)[number];

export const WORK_ORDER_DRAFT_STATUS_LABELS = {
  DRAFT: "草稿",
  SUBMITTED: "已提交",
  DISCARDED: "已放弃",
} as const;
export type WorkOrderDraftStatusName =
  keyof typeof WORK_ORDER_DRAFT_STATUS_LABELS;

export type WorkOrderItemDraft = {
  category: "PART" | "CONSUMABLE";
  name: string;
  quantity: string;
  unit: string;
  totalCost: string | null;
  source: "SERVICE_PROVIDER" | "SELF_PURCHASED" | "UNKNOWN";
  brand: string | null;
  modelNumber: string | null;
  partNumber: string | null;
  supplierName: string | null;
  purchaseUrl: string | null;
  notes: string | null;
};

export type WorkOrderStockDraft = {
  partId: string;
  quantity: string;
  /** null: first in, first out over the part's batches. */
  batchId: string | null;
  install: boolean;
  position: string | null;
  notes: string | null;
};

export type WorkOrderUpkeepDraft = {
  ruleId: string;
  kind: WorkOrderUpkeepKind;
  notes: string | null;
};

/** Who bore (part of) the cost: a package use, a warranty, goodwill… (M9). */
export type WorkOrderCoverageDraft = {
  /** Item row it applies to, or null for the whole order. */
  itemIndex: number | null;
  kind: CoverageKindName;
  packageItemId: string | null;
  policyId: string | null;
  claimId: string | null;
  quantity: string;
  estimatedValue: string | null;
  notes: string | null;
};

/** Everything a draft holds. Loosely checked on save, strictly on submit. */
export type WorkOrderPayload = {
  type: "MAINTENANCE" | "REPAIR";
  /** ISO timestamp, or null while not filled in. */
  occurredAt: string | null;
  odometerKm: string | null;
  title: string;
  /** What was actually paid for this order; stock issued is not included. */
  totalCost: string | null;
  providerName: string | null;
  locationName: string | null;
  description: string | null;
  notes: string | null;
  orderNumber: string | null;
  laborHours: string | null;
  laborCost: string | null;
  items: WorkOrderItemDraft[];
  stock: WorkOrderStockDraft[];
  upkeep: WorkOrderUpkeepDraft[];
  attachmentIds: string[];
  /** Added in M9; drafts saved before have none. */
  coverage: WorkOrderCoverageDraft[];
};

export function emptyWorkOrderPayload(): WorkOrderPayload {
  return {
    type: "MAINTENANCE",
    occurredAt: null,
    odometerKm: null,
    title: "",
    totalCost: null,
    providerName: null,
    locationName: null,
    description: null,
    notes: null,
    orderNumber: null,
    laborHours: null,
    laborCost: null,
    items: [],
    stock: [],
    upkeep: [],
    attachmentIds: [],
    coverage: [],
  };
}

function moneyUnits(value: string | null): bigint | null {
  if (value === null || value.trim() === "") return null;
  try {
    return toUnits(value, MONEY_SCALE);
  } catch {
    return null;
  }
}

/**
 * Suggested cash paid for the order: labour plus the cost of each item
 * bought for it. Stock issued from household inventory was paid when it was
 * purchased, so it is never part of this. Items without a cost are counted
 * as unknown, never as zero.
 */
export function suggestedCashTotal(
  payload: Pick<WorkOrderPayload, "laborCost" | "items">,
): { total: string | null; unknownCount: number } {
  let total = BigInt(0);
  let known = 0;
  let unknownCount = 0;

  const labor = moneyUnits(payload.laborCost);
  if (labor !== null) {
    total += labor;
    known += 1;
  } else if (payload.laborCost !== null && payload.laborCost.trim() !== "") {
    unknownCount += 1;
  }

  for (const item of payload.items) {
    const units = moneyUnits(item.totalCost);
    if (units === null) {
      unknownCount += 1;
      continue;
    }
    total += units;
    known += 1;
  }

  return {
    total: known === 0 ? null : fromUnits(total, MONEY_SCALE),
    unknownCount,
  };
}

/**
 * Consumption cost of issued stock: quantity x batch unit cost per movement.
 * Movements without a known unit cost are reported, not counted as zero.
 */
export function consumptionCost(
  movements: readonly { quantity: string; unitCost: string | null }[],
): { total: string; unknownCount: number } {
  let total = BigInt(0);
  let unknownCount = 0;

  for (const movement of movements) {
    if (movement.unitCost === null) {
      unknownCount += 1;
      continue;
    }
    total += toUnits(
      stockValue(movement.quantity, movement.unitCost),
      MONEY_SCALE,
    );
  }

  return { total: fromUnits(total, MONEY_SCALE), unknownCount };
}

// ------------------------------------------------------------------ DTOs

export type WorkOrderDraftSummaryDto = {
  id: string;
  title: string;
  revision: number;
  updatedAt: string;
  updatedByName: string;
};

export type WorkOrderPartOptionDto = {
  id: string;
  name: string;
  stockUnit: string;
  oemNumber: string | null;
  onHand: string;
  fitStatus: string | null;
  batches: { id: string; label: string; onHand: string }[];
};

export type WorkOrderRuleOptionDto = {
  id: string;
  itemName: string;
  action: string;
  kind: string;
};

export type WorkOrderFileOptionDto = {
  id: string;
  originalName: string;
  createdAt: string;
};

export type WorkOrderDraftPageDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  draft: {
    id: string;
    status: WorkOrderDraftStatusName;
    revision: number;
    title: string;
    payload: WorkOrderPayload;
    serviceRecordId: string | null;
    createdByName: string;
    updatedAt: string;
    updatedByName: string;
  };
  canDiscard: boolean;
  options: {
    parts: WorkOrderPartOptionDto[];
    rules: WorkOrderRuleOptionDto[];
    files: WorkOrderFileOptionDto[];
    /** Packages, warranties and claims that can bear a cost (M9). */
    coverage: CoverageOptionsDto;
  };
};

export type WorkOrderInfoVersionDto = {
  versionNumber: number;
  orderNumber: string | null;
  laborHours: string | null;
  laborCost: string | null;
  correctionReason: string | null;
  createdAt: string;
  createdByName: string;
};

export type WorkOrderStockLineDto = {
  id: string;
  partId: string;
  partName: string;
  stockUnit: string;
  operationId: string | null;
  /** Issued quantity (0 for a line that cancels the previous one). */
  quantity: string;
  returnedQuantity: string;
  cost: string;
  unknownCostCount: number;
  reversed: boolean;
  installCount: number;
  replacesLineId: string | null;
  replacedByLineId: string | null;
  correctionReason: string | null;
  createdAt: string;
  createdByName: string;
};

export type WorkOrderUpkeepDto = {
  eventId: string;
  ruleId: string;
  itemName: string;
  kind: string;
  performedOn: string | null;
  voided: boolean;
};

export type WorkOrderFileDto = {
  attachmentId: string;
  originalName: string;
};

export type WorkOrderSectionDto = {
  draftId: string | null;
  info: WorkOrderInfoVersionDto[];
  stockLines: WorkOrderStockLineDto[];
  upkeep: WorkOrderUpkeepDto[];
  files: WorkOrderFileDto[];
  /** Consumption cost of live (not replaced) stock lines. */
  stockCost: string;
  stockUnknownCostCount: number;
};
