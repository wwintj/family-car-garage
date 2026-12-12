import "server-only";

import {
  businessToday,
  compareBusinessDates,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import { comparePlans } from "@/lib/maintenance-plan";
import { REMINDER_JOB_NAME } from "@/lib/maintenance-reminders";
import type {
  CalendarDto,
  JobRunDto,
  PlanItemDto,
  RemindersPageDto,
} from "@/lib/reminder-types";
import { getPrismaClient } from "@/server/db/prisma";
import {
  knowledgeVehicleWhere,
  type KnowledgeViewer,
} from "@/server/knowledge/knowledge-actor";
import { loadVehiclePlans } from "@/server/maintenance/maintenance-plans";

const MAX_NOTIFICATIONS = 100;
const MAX_REMINDER_RECORDS = 100;
const MAX_TODO = 8;

/**
 * Notifications are filtered by the viewer's current access, not only by
 * recipient: once access is revoked, old notifications stop showing.
 */
function visibleNotificationWhere(viewer: KnowledgeViewer) {
  return {
    userId: viewer.id,
    reminder: { vehicle: knowledgeVehicleWhere(viewer) },
  };
}

export async function getUnreadNotificationCount(
  viewer: KnowledgeViewer,
): Promise<number> {
  return getPrismaClient().notification.count({
    where: { ...visibleNotificationWhere(viewer), readAt: null },
  });
}

function countOf(counts: unknown, key: string): number {
  if (counts && typeof counts === "object" && key in counts) {
    const value = (counts as Record<string, unknown>)[key];
    return typeof value === "number" ? value : 0;
  }
  return 0;
}

export async function getRemindersPage(
  viewer: KnowledgeViewer,
): Promise<RemindersPageDto> {
  const prisma = getPrismaClient();
  const admin = viewer.role === "SUPER_ADMIN";

  const [notifications, unreadCount, reminders, runs] = await Promise.all([
    prisma.notification.findMany({
      where: visibleNotificationWhere(viewer),
      select: {
        id: true,
        title: true,
        body: true,
        createdAt: true,
        readAt: true,
        reminder: { select: { vehicleId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: MAX_NOTIFICATIONS,
    }),
    getUnreadNotificationCount(viewer),
    prisma.maintenanceReminder.findMany({
      where: {
        vehicle: { ...knowledgeVehicleWhere(viewer), status: "ACTIVE" },
        status: { in: ["PENDING", "SENT"] },
      },
      select: {
        id: true,
        vehicleId: true,
        vehicle: { select: { name: true } },
        rule: {
          select: {
            versions: {
              select: { itemName: true },
              orderBy: { versionNumber: "desc" },
              take: 1,
            },
          },
        },
        direction: true,
        dueDate: true,
        dueKm: true,
        offsetValue: true,
        scheduledOn: true,
        status: true,
        sentAt: true,
        cancelledAt: true,
      },
      orderBy: [
        { status: "asc" },
        { scheduledOn: "asc" },
        { createdAt: "asc" },
      ],
      take: MAX_REMINDER_RECORDS,
    }),
    admin
      ? prisma.jobRun.findMany({
          where: { jobName: REMINDER_JOB_NAME },
          select: {
            id: true,
            trigger: true,
            triggeredBy: { select: { displayName: true } },
            status: true,
            startedAt: true,
            finishedAt: true,
            vehicleCount: true,
            failedVehicles: true,
            counts: true,
          },
          orderBy: { startedAt: "desc" },
          take: 10,
        })
      : Promise.resolve(null),
  ]);

  const jobRuns: JobRunDto[] | null =
    runs?.map((run) => ({
      id: run.id,
      trigger: run.trigger,
      triggeredByName: run.triggeredBy?.displayName ?? null,
      status: run.status,
      startedAt: run.startedAt.toISOString(),
      finishedAt: run.finishedAt?.toISOString() ?? null,
      vehicleCount: run.vehicleCount,
      failedVehicles: run.failedVehicles,
      sent: countOf(run.counts, "sent"),
      notifications: countOf(run.counts, "notifications"),
    })) ?? null;

  return {
    notifications: notifications.map((notification) => ({
      id: notification.id,
      title: notification.title,
      body: notification.body,
      createdAt: notification.createdAt.toISOString(),
      readAt: notification.readAt?.toISOString() ?? null,
      vehicleId: notification.reminder.vehicleId,
    })),
    unreadCount,
    reminders: reminders.map((reminder) => ({
      id: reminder.id,
      vehicleId: reminder.vehicleId,
      vehicleName: reminder.vehicle.name,
      itemName: reminder.rule.versions[0]?.itemName ?? "",
      direction: reminder.direction,
      dueDate:
        reminder.dueDate === null
          ? null
          : dateColumnToBusinessDate(reminder.dueDate),
      dueKm: reminder.dueKm === null ? null : reminder.dueKm.toString(),
      offsetValue: reminder.offsetValue,
      scheduledOn:
        reminder.scheduledOn === null
          ? null
          : dateColumnToBusinessDate(reminder.scheduledOn),
      status: reminder.status,
      sentAt: reminder.sentAt?.toISOString() ?? null,
      cancelledAt: reminder.cancelledAt?.toISOString() ?? null,
    })),
    jobRuns,
    canRunJob:
      admin && viewer.status === "ACTIVE" && !viewer.mustChangePassword,
  };
}

/** Plans of every active vehicle the viewer may see. */
async function visiblePlanItems(
  viewer: KnowledgeViewer,
  now: Date,
): Promise<{ items: PlanItemDto[]; vehicleCount: number }> {
  const prisma = getPrismaClient();
  const today = businessToday(now);
  const vehicles = await prisma.vehicle.findMany({
    where: { ...knowledgeVehicleWhere(viewer), status: "ACTIVE" },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const items: PlanItemDto[] = [];
  for (const vehicle of vehicles) {
    const { plans } = await loadVehiclePlans(prisma, vehicle.id, today);
    for (const plan of plans) {
      items.push({
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        ruleId: plan.ruleId,
        itemName: plan.itemName,
        plan: plan.plan,
        hasConflict: plan.hasConflict,
      });
    }
  }

  items.sort((left, right) => comparePlans(left, right));
  return { items, vehicleCount: vehicles.length };
}

export function normalizeCalendarMonth(
  value: string | string[] | undefined,
  now: Date = new Date(),
): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (candidate && /^(19|2\d)\d{2}-(0[1-9]|1[0-2])$/.test(candidate)) {
    return candidate;
  }
  return businessToday(now).slice(0, 7);
}

export async function getCalendar(
  viewer: KnowledgeViewer,
  month: string,
  now: Date = new Date(),
): Promise<CalendarDto> {
  const { items, vehicleCount } = await visiblePlanItems(viewer, now);
  const monthStart = `${month}-01`;
  const calendar: CalendarDto = {
    month,
    today: businessToday(now),
    days: {},
    overdue: [],
    mileageOnly: [],
    unknown: [],
    condition: [],
    vehicleCount,
  };

  for (const item of items) {
    const { plan } = item;

    if (plan.status === "INACTIVE") continue;
    if (plan.status === "CONDITION") {
      calendar.condition.push(item);
      continue;
    }

    if (plan.dueDate !== null && plan.dateStatus !== null) {
      if (plan.dueDate.startsWith(month)) {
        (calendar.days[plan.dueDate] ??= []).push(item);
      } else if (
        compareBusinessDates(plan.dueDate, monthStart) < 0 &&
        plan.dateStatus === "OVERDUE"
      ) {
        calendar.overdue.push(item);
      }
      continue;
    }

    if (plan.dueKm !== null && plan.kmStatus !== null) {
      calendar.mileageOnly.push(item);
      continue;
    }

    calendar.unknown.push(item);
  }

  return calendar;
}

/** Overdue and due-soon items for the dashboard, most urgent first. */
export async function getMaintenanceTodo(
  viewer: KnowledgeViewer,
  now: Date = new Date(),
): Promise<{ items: PlanItemDto[]; total: number }> {
  const { items } = await visiblePlanItems(viewer, now);
  const open = items.filter(
    (item) => item.plan.status === "OVERDUE" || item.plan.status === "DUE_SOON",
  );

  return { items: open.slice(0, MAX_TODO), total: open.length };
}
