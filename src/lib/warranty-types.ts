// M9 warranty, service packages, claims and free / covered work: shared
// types, labels and pure calculations. No React, no server imports.

import { daysBetween, type BusinessDate } from "@/lib/business-date";
import { compareDecimal, subtractDecimal } from "@/lib/inventory-math";

const KM_SCALE = 1;

/** Within this many days or kilometres a warranty or package is "expiring". */
export const EXPIRING_DAYS = 60;
export const EXPIRING_KM = "2000";

export const MAX_PACKAGE_ITEMS = 20;
export const MAX_COVERAGES_PER_RECORD = 30;

export const WARRANTY_KIND_LABELS = {
  MANUFACTURER: "厂家整车质保",
  POWERTRAIN: "厂家动力总成质保",
  COMPONENT: "部件质保",
  EXTENDED: "延保",
  DEALER: "经销商质保",
  OTHER: "其他",
} as const;
export type WarrantyKindName = keyof typeof WARRANTY_KIND_LABELS;
export const WARRANTY_KINDS = Object.keys(
  WARRANTY_KIND_LABELS,
) as WarrantyKindName[];

export const CONFIRMATION_LABELS = {
  CONFIRMED: "已核对合同",
  UNCONFIRMED: "待核实",
} as const;
export type ConfirmationName = keyof typeof CONFIRMATION_LABELS;

export const CLAIM_STATUS_LABELS = {
  REPORTED: "已报修",
  APPROVED: "已同意",
  PARTIALLY_APPROVED: "部分同意",
  REJECTED: "已拒绝",
  WITHDRAWN: "已撤回",
} as const;
export type ClaimStatusName = keyof typeof CLAIM_STATUS_LABELS;
export const CLAIM_STATUSES = Object.keys(
  CLAIM_STATUS_LABELS,
) as ClaimStatusName[];

export const COVERAGE_KIND_LABELS = {
  PACKAGE: "套餐抵扣",
  WARRANTY: "质保免费",
  CAMPAIGN: "厂家活动",
  GOODWILL: "商家赠送",
  OTHER_FREE: "其他免费",
} as const;
export type CoverageKindName = keyof typeof COVERAGE_KIND_LABELS;
export const COVERAGE_KINDS = Object.keys(
  COVERAGE_KIND_LABELS,
) as CoverageKindName[];

export type TermState =
  "VOIDED" | "NOT_STARTED" | "ACTIVE" | "EXPIRING" | "EXPIRED" | "UNKNOWN";

export const TERM_STATE_LABELS: Record<TermState, string> = {
  VOIDED: "已作废",
  NOT_STARTED: "未开始",
  ACTIVE: "有效",
  EXPIRING: "即将到期",
  EXPIRED: "已过期",
  UNKNOWN: "无法判断",
};

export type TermInput = {
  startsOn: BusinessDate | null;
  endsOn: BusinessDate | null;
  /** Absolute odometer limit in km, e.g. "100000.0". */
  endKm: string | null;
  isVoided: boolean;
};

export type TermStatus = {
  state: TermState;
  /** Days until (and including) the end date; negative once past. */
  daysLeft: number | null;
  /** Kilometres left before the limit; negative once past. null if unknown. */
  kmLeft: string | null;
  expiredBy: "DATE" | "MILEAGE" | null;
};

/**
 * Status of a warranty or package from its own dates and mileage limit only:
 * never from the model year or purchase date. An unknown odometer is not 0:
 * the mileage limit is then simply not evaluated.
 */
export function termStatus(
  input: TermInput,
  today: BusinessDate,
  currentKm: string | null,
): TermStatus {
  const daysLeft =
    input.endsOn === null ? null : daysBetween(today, input.endsOn);
  const kmLeft =
    input.endKm === null || currentKm === null
      ? null
      : subtractDecimal(input.endKm, currentKm, KM_SCALE);

  if (input.isVoided) {
    return { state: "VOIDED", daysLeft, kmLeft, expiredBy: null };
  }

  const dateExpired = daysLeft !== null && daysLeft < 0;
  const kmExpired =
    kmLeft !== null && compareDecimal(kmLeft, "0", KM_SCALE) < 0;
  if (dateExpired || kmExpired) {
    return {
      state: "EXPIRED",
      daysLeft,
      kmLeft,
      expiredBy: dateExpired ? "DATE" : "MILEAGE",
    };
  }

  if (input.startsOn !== null && daysBetween(today, input.startsOn) > 0) {
    return { state: "NOT_STARTED", daysLeft, kmLeft, expiredBy: null };
  }

  if (input.endsOn === null && input.endKm === null) {
    return { state: "UNKNOWN", daysLeft, kmLeft, expiredBy: null };
  }

  const expiring =
    (daysLeft !== null && daysLeft <= EXPIRING_DAYS) ||
    (kmLeft !== null && compareDecimal(kmLeft, EXPIRING_KM, KM_SCALE) <= 0);

  return {
    state: expiring ? "EXPIRING" : "ACTIVE",
    daysLeft,
    kmLeft,
    expiredBy: null,
  };
}

/**
 * Whether a package may still be used for a service on `serviceDate` at
 * `serviceKm`. Returns the reason it may not, or null.
 */
export function packageUseBlocker(
  input: TermInput,
  serviceDate: BusinessDate,
  serviceKm: string | null,
): "VOIDED" | "NOT_STARTED" | "EXPIRED" | "MILEAGE_EXCEEDED" | null {
  if (input.isVoided) return "VOIDED";
  if (input.startsOn !== null && daysBetween(serviceDate, input.startsOn) > 0) {
    return "NOT_STARTED";
  }
  if (input.endsOn !== null && daysBetween(serviceDate, input.endsOn) < 0) {
    return "EXPIRED";
  }
  if (
    input.endKm !== null &&
    serviceKm !== null &&
    compareDecimal(serviceKm, input.endKm, KM_SCALE) > 0
  ) {
    return "MILEAGE_EXCEEDED";
  }
  return null;
}

/** Remaining uses of a package entitlement; never below 0. */
export function remainingUses(quantity: number, used: number): number {
  return Math.max(0, quantity - used);
}

// ------------------------------------------------------------------ DTOs

export type WarrantyPolicyDto = {
  id: string;
  versionNumber: number;
  kind: WarrantyKindName;
  title: string;
  provider: string | null;
  contractNumber: string | null;
  startsOn: string | null;
  endsOn: string | null;
  startOdometerKm: string | null;
  endOdometerKm: string | null;
  coverage: string | null;
  exclusions: string | null;
  confirmation: ConfirmationName;
  confirmationNote: string | null;
  attachment: { id: string; name: string } | null;
  notes: string | null;
  isVoided: boolean;
  status: TermStatus;
  updatedAt: string;
  updatedByName: string;
  history: {
    versionNumber: number;
    reason: string | null;
    createdAt: string;
    createdByName: string;
  }[];
};

export type ServicePackageItemDto = {
  id: string;
  name: string;
  quantity: number;
  used: number;
  remaining: number;
};

export type ServicePackageDto = {
  id: string;
  versionNumber: number;
  name: string;
  provider: string | null;
  purchasedOn: string | null;
  pricePaid: string | null;
  validFrom: string | null;
  validUntil: string | null;
  mileageLimitKm: string | null;
  confirmation: ConfirmationName;
  attachment: { id: string; name: string } | null;
  notes: string | null;
  isVoided: boolean;
  status: TermStatus;
  items: ServicePackageItemDto[];
  updatedAt: string;
  updatedByName: string;
};

export type WarrantyClaimDto = {
  id: string;
  policyId: string | null;
  policyTitle: string | null;
  serviceRecordId: string | null;
  serviceRecordTitle: string | null;
  versionNumber: number;
  reportedOn: string;
  issue: string;
  status: ClaimStatusName;
  approvedAmount: string | null;
  ownerPaid: string | null;
  notes: string | null;
  history: {
    versionNumber: number;
    status: ClaimStatusName;
    createdAt: string;
    createdByName: string;
  }[];
};

export type CoverageDto = {
  id: string;
  kind: CoverageKindName;
  serviceItemId: string | null;
  serviceItemName: string | null;
  packageId: string | null;
  packageName: string | null;
  packageItemName: string | null;
  policyId: string | null;
  policyTitle: string | null;
  claimId: string | null;
  quantity: number;
  estimatedValue: string | null;
  notes: string | null;
  createdAt: string;
  createdByName: string;
  voided: boolean;
  voidReason: string | null;
};

/** Options for picking what bore a cost, on a record or a work order. */
export type CoverageOptionsDto = {
  packages: {
    id: string;
    name: string;
    status: TermState;
    items: { id: string; name: string; remaining: number }[];
  }[];
  policies: { id: string; title: string; status: TermState }[];
  claims: { id: string; label: string; policyId: string | null }[];
};

export type ServiceRecordCoverageDto = {
  coverages: CoverageDto[];
  options: CoverageOptionsDto;
  items: { id: string; name: string; totalCost: string | null }[];
  /** Items marked free that still carry a cost: shown as a hint only. */
  paidButCovered: string[];
  canVoid: boolean;
};

export type WarrantyPageDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  currentKm: string | null;
  today: string;
  canManage: boolean;
  policies: WarrantyPolicyDto[];
  packages: ServicePackageDto[];
  claims: WarrantyClaimDto[];
  attachments: { id: string; name: string }[];
  serviceRecords: { id: string; label: string }[];
};

/** An expiring or expired warranty / package, for the home page and calendar. */
export type TermAlertDto = {
  vehicleId: string;
  vehicleName: string;
  kind: "WARRANTY" | "PACKAGE";
  id: string;
  title: string;
  state: "EXPIRING" | "EXPIRED";
  endsOn: string | null;
  daysLeft: number | null;
  kmLeft: string | null;
  unconfirmed: boolean;
};
