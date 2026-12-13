import {
  addDays,
  compareBusinessDates,
  daysBetween,
  type BusinessDate,
} from "./business-date";
import type { ExpectedReminder } from "./maintenance-reminders";

/** M12: warranty / package expiry thresholds (days before the end date). */
export const EXPIRY_REMINDER_DAYS = [30, 7, 0] as const;

export const EXPIRY_CATCH_UP_DAYS = 7;

export type ExpirySourceKindName = "WARRANTY" | "PACKAGE";

export type ExpiryTerm = {
  sourceKind: ExpirySourceKindName;
  sourceId: string;
  title: string;
  /** Latest version's end date; null = no date, so no reminders. */
  endsOn: BusinessDate | null;
  isVoided: boolean;
};

/**
 * Expected reminders of one term, in the same shape as M6 maintenance
 * reminders so the same sync planner (cancel before send, smallest due
 * offset only) applies. The key contains the end date: a corrected end date
 * cancels the old pending reminders and creates new ones.
 */
export function expectedExpiryReminders(
  term: ExpiryTerm,
  today: BusinessDate,
): ExpectedReminder[] {
  if (term.isVoided || term.endsOn === null) return [];
  // Terms that ended more than a week ago stay quiet (a term entered late
  // is history); a job that was down for a few days still catches up.
  if (daysBetween(term.endsOn, today) > EXPIRY_CATCH_UP_DAYS) return [];

  const groupKey = `expiry:${term.sourceKind}:${term.sourceId}:${term.endsOn}`;
  return EXPIRY_REMINDER_DAYS.map((offset) => ({
    ruleId: term.sourceId,
    direction: "DATE" as const,
    dueDate: term.endsOn,
    dueKm: null,
    offsetValue: offset,
    scheduledOn: addDays(term.endsOn!, -offset),
    groupKey,
    dedupeKey: `${groupKey}:${offset}`,
  }));
}

export function expiryIsDue(
  reminder: Pick<ExpectedReminder, "scheduledOn">,
  today: BusinessDate,
): boolean {
  return (
    reminder.scheduledOn !== null &&
    compareBusinessDates(reminder.scheduledOn, today) <= 0
  );
}

/** Notification text: vehicle name, the term's title and the date only. */
export function expiryMessage(input: {
  vehicleName: string;
  sourceKind: ExpirySourceKindName;
  title: string;
  endsOn: BusinessDate;
  today: BusinessDate;
}): { title: string; body: string } {
  const kind = input.sourceKind === "WARRANTY" ? "质保" : "服务套餐";
  const days = daysBetween(input.today, input.endsOn);
  const status =
    days > 0
      ? `还有 ${days} 天到期`
      : days === 0
        ? "今天到期"
        : `已过期 ${-days} 天`;
  return {
    title: `${input.vehicleName}：${kind}「${input.title.slice(0, 60)}」${status}`,
    body: `到期日期 ${input.endsOn}`,
  };
}
