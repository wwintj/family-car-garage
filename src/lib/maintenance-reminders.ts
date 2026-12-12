/**
 * Pure reminder rules (M6). Which reminders a plan needs, which of them are
 * due, and what one run must create, restore, cancel, send or skip. No I/O:
 * the job feeds in the plans from `computeMaintenancePlan` and the stored
 * reminders, and writes the result.
 */
import {
  addDays,
  compareBusinessDates,
  type BusinessDate,
} from "./business-date";
import type { MaintenancePlanDto } from "./maintenance-types";

export const DEFAULT_REMINDER_DAYS = "90,30,7,0";
export const DEFAULT_REMINDER_KM = "1000,0";
export const MAX_REMINDER_OFFSETS = 6;
export const MAX_REMINDER_DAYS = 3650;
export const MAX_REMINDER_KM = 100_000;
export const REMINDER_JOB_NAME = "maintenance-reminders";

export type ReminderDirectionName = "DATE" | "MILEAGE";
export type ReminderStatusName = "PENDING" | "SENT" | "CANCELLED" | "SKIPPED";

export const REMINDER_STATUS_LABELS: Record<ReminderStatusName, string> = {
  PENDING: "待发送",
  SENT: "已发送",
  CANCELLED: "已取消",
  SKIPPED: "已跳过",
};

/**
 * Parses an offset list such as "90, 30,7,0" into unique whole numbers,
 * largest first. Empty text means "no reminders in this direction".
 */
export function parseOffsets(
  value: string,
  max: number,
): { ok: true; offsets: number[] } | { ok: false; message: string } {
  const trimmed = value.trim();
  if (trimmed === "") return { ok: true, offsets: [] };

  const parts = trimmed.split(/[,，\s]+/).filter((part) => part !== "");
  const offsets = new Set<number>();

  for (const part of parts) {
    if (!/^\d{1,6}$/.test(part)) {
      return { ok: false, message: "提醒档位只能填写非负整数，用逗号分隔" };
    }
    const offset = Number(part);
    if (offset > max) {
      return { ok: false, message: `提醒档位不能超过 ${max}` };
    }
    offsets.add(offset);
  }

  if (offsets.size > MAX_REMINDER_OFFSETS) {
    return { ok: false, message: `提醒档位最多 ${MAX_REMINDER_OFFSETS} 个` };
  }

  return { ok: true, offsets: [...offsets].sort((a, b) => b - a) };
}

export function formatOffsets(offsets: readonly number[]): string {
  return offsets.join(",");
}

/** Stored offsets are validated on write; anything odd yields no reminders. */
function storedOffsets(value: string, max: number): number[] {
  const parsed = parseOffsets(value, max);
  return parsed.ok ? parsed.offsets : [];
}

export type ReminderRuleInput = {
  ruleId: string;
  reminderDays: string;
  reminderKm: string;
  plan: MaintenancePlanDto;
};

export type ExpectedReminder = {
  ruleId: string;
  direction: ReminderDirectionName;
  dueDate: BusinessDate | null;
  dueKm: string | null;
  offsetValue: number;
  scheduledOn: BusinessDate | null;
  /** The due value without the offset: reminders of one due value. */
  groupKey: string;
  dedupeKey: string;
};

/** Plans without a trustworthy due value never produce reminders. */
const SILENT_STATUSES = new Set<MaintenancePlanDto["status"]>([
  "INACTIVE",
  "CONDITION",
  "NEEDS_BASELINE",
  "AWAITING_CBS",
]);

/**
 * Every reminder a rule's current plan calls for: one per date offset when
 * the date direction is known, one per mileage offset when the mileage
 * direction is known. Same plan in, same keys out.
 */
export function expectedReminders(
  input: ReminderRuleInput,
): ExpectedReminder[] {
  const { plan, ruleId } = input;
  if (SILENT_STATUSES.has(plan.status)) return [];

  const result: ExpectedReminder[] = [];

  if (plan.dueDate !== null && plan.dateStatus !== null) {
    const groupKey = `${ruleId}:D:${plan.dueDate}`;
    for (const offset of storedOffsets(input.reminderDays, MAX_REMINDER_DAYS)) {
      result.push({
        ruleId,
        direction: "DATE",
        dueDate: plan.dueDate,
        dueKm: null,
        offsetValue: offset,
        scheduledOn: addDays(plan.dueDate, -offset),
        groupKey,
        dedupeKey: `${groupKey}:${offset}`,
      });
    }
  }

  if (
    plan.dueKm !== null &&
    plan.kmRemaining !== null &&
    plan.kmStatus !== null &&
    plan.kmUnavailable === null
  ) {
    const groupKey = `${ruleId}:K:${plan.dueKm}`;
    for (const offset of storedOffsets(input.reminderKm, MAX_REMINDER_KM)) {
      result.push({
        ruleId,
        direction: "MILEAGE",
        dueDate: null,
        dueKm: plan.dueKm,
        offsetValue: offset,
        scheduledOn: null,
        groupKey,
        dedupeKey: `${groupKey}:${offset}`,
      });
    }
  }

  return result;
}

/** A date reminder is due on its day; a mileage one within its distance. */
export function reminderIsDue(
  reminder: Pick<ExpectedReminder, "direction" | "scheduledOn" | "offsetValue">,
  today: BusinessDate,
  kmRemaining: string | null,
): boolean {
  if (reminder.direction === "DATE") {
    return (
      reminder.scheduledOn !== null &&
      compareBusinessDates(reminder.scheduledOn, today) <= 0
    );
  }

  return kmRemaining !== null && Number(kmRemaining) <= reminder.offsetValue;
}

export type StoredReminder = {
  id: string;
  dedupeKey: string;
  status: ReminderStatusName;
};

export type ReminderSyncPlan = {
  create: ExpectedReminder[];
  /** Cancelled reminders that a correction made necessary again. */
  restore: string[];
  /** Pending reminders the current plan no longer calls for. */
  cancel: string[];
  /** Keys to send now: the smallest due offset of each due value. */
  send: string[];
  /** Keys that are due but superseded by a smaller offset. */
  skip: string[];
};

/**
 * What one run does for one vehicle. Sent reminders are never touched;
 * pending ones that are no longer expected are cancelled before anything is
 * sent, so an outdated reminder cannot go out after a correction. Within one
 * due value only the smallest due offset is sent (a job that was stopped for
 * a while does not send 90, 30 and 7 days at once).
 */
export function planReminderSync(input: {
  expected: readonly ExpectedReminder[];
  stored: readonly StoredReminder[];
  isDue: (reminder: ExpectedReminder) => boolean;
}): ReminderSyncPlan {
  const storedByKey = new Map(
    input.stored.map((reminder) => [reminder.dedupeKey, reminder]),
  );
  const expectedKeys = new Set(input.expected.map((item) => item.dedupeKey));
  const result: ReminderSyncPlan = {
    create: [],
    restore: [],
    cancel: [],
    send: [],
    skip: [],
  };

  for (const reminder of input.stored) {
    if (
      reminder.status === "PENDING" &&
      !expectedKeys.has(reminder.dedupeKey)
    ) {
      result.cancel.push(reminder.id);
    }
  }

  // Status of each expected reminder once creations and restores are done.
  const statusOf = new Map<string, ReminderStatusName>();
  for (const item of input.expected) {
    const stored = storedByKey.get(item.dedupeKey);
    if (!stored) {
      result.create.push(item);
      statusOf.set(item.dedupeKey, "PENDING");
    } else if (stored.status === "CANCELLED") {
      result.restore.push(stored.id);
      statusOf.set(item.dedupeKey, "PENDING");
    } else {
      statusOf.set(item.dedupeKey, stored.status);
    }
  }

  const sentOffsets = new Map<string, number>();
  for (const reminder of input.stored) {
    if (reminder.status !== "SENT") continue;
    const split = reminder.dedupeKey.lastIndexOf(":");
    const groupKey = reminder.dedupeKey.slice(0, split);
    const offset = Number(reminder.dedupeKey.slice(split + 1));
    if (!Number.isInteger(offset)) continue;
    sentOffsets.set(
      groupKey,
      Math.min(sentOffsets.get(groupKey) ?? Infinity, offset),
    );
  }

  const groups = new Map<string, ExpectedReminder[]>();
  for (const item of input.expected) {
    const group = groups.get(item.groupKey) ?? [];
    group.push(item);
    groups.set(item.groupKey, group);
  }

  for (const group of groups.values()) {
    const due = group.filter(
      (item) => statusOf.get(item.dedupeKey) === "PENDING" && input.isDue(item),
    );
    if (due.length === 0) continue;

    // Every sent reminder of this due value counts, including offsets the
    // rule no longer lists (thresholds may have been edited since).
    const smallestSent = sentOffsets.get(group[0]!.groupKey) ?? Infinity;
    due.sort((left, right) => left.offsetValue - right.offsetValue);
    const [first, ...rest] = due;

    if (first!.offsetValue >= smallestSent) {
      // A closer reminder already went out: nothing earlier is useful now.
      result.skip.push(...due.map((item) => item.dedupeKey));
    } else {
      result.send.push(first!.dedupeKey);
      result.skip.push(...rest.map((item) => item.dedupeKey));
    }
  }

  return result;
}

function formatKm(value: string): string {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.round(number).toLocaleString("en-US")
    : value;
}

/**
 * Notification text, fixed at send time. Only the vehicle name, the item
 * and the due values: never the VIN, the plate or notes.
 */
export function reminderMessage(input: {
  vehicleName: string;
  itemName: string;
  direction: ReminderDirectionName;
  plan: MaintenancePlanDto;
}): { title: string; body: string } {
  const { plan } = input;
  let status: string;
  let body: string;

  if (input.direction === "DATE") {
    const days = plan.daysRemaining ?? 0;
    status =
      days > 0
        ? `还有 ${days} 天到期`
        : days === 0
          ? "今天到期"
          : `已过期 ${-days} 天`;
    body = `计划日期 ${plan.dueDate ?? "未知"}${
      plan.dueDateEstimated ? "（按不精确的日期估算）" : ""
    }`;
  } else {
    const remaining = Number(plan.kmRemaining ?? "0");
    status =
      remaining > 0
        ? `还剩约 ${formatKm(plan.kmRemaining ?? "0")} 公里`
        : "已到里程";
    body = `计划里程 ${formatKm(plan.dueKm ?? "0")} 公里`;
  }

  return {
    title: `${input.vehicleName} · ${input.itemName}：${status}`.slice(0, 200),
    body: body.slice(0, 500),
  };
}
