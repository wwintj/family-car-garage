import "server-only";

import { randomBytes } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";
import {
  businessDateToDateColumn,
  businessToday,
  type BusinessDate,
} from "@/lib/business-date";
import {
  expectedReminders,
  planReminderSync,
  REMINDER_JOB_NAME,
  reminderIsDue,
  reminderMessage,
  type ExpectedReminder,
} from "@/lib/maintenance-reminders";
import { getPrismaClient } from "@/server/db/prisma";
import { lockUserRows, lockVehicleRow } from "@/server/db/row-locks";
import {
  loadVehiclePlans,
  type VehiclePlan,
} from "@/server/maintenance/maintenance-plans";

import { syncVehicleExpiries } from "./expiry-reminders";

type Tx = Prisma.TransactionClient;

export const REMINDER_LEASE_MS = 10 * 60 * 1000;

export type ReminderJobCounts = {
  created: number;
  restored: number;
  cancelled: number;
  sent: number;
  skipped: number;
  notifications: number;
  expiryCreated: number;
  expiryCancelled: number;
  expirySent: number;
  expiryNotifications: number;
};

export type ReminderJobResult =
  | { status: "BUSY" }
  | {
      status: "SUCCEEDED" | "PARTIAL" | "FAILED";
      runId: string;
      vehicleCount: number;
      failedVehicles: number;
      counts: ReminderJobCounts;
    };

function emptyCounts(): ReminderJobCounts {
  return {
    created: 0,
    restored: 0,
    cancelled: 0,
    sent: 0,
    skipped: 0,
    notifications: 0,
    expiryCreated: 0,
    expiryCancelled: 0,
    expirySent: 0,
    expiryNotifications: 0,
  };
}

export function newLeaseHolder(): string {
  return `${process.pid}-${randomBytes(6).toString("hex")}`;
}

class RecipientsChangedError extends Error {
  constructor() {
    super("Vehicle recipients changed during the run");
  }
}

/** Active users who may see the vehicle right now: grantees and super admins. */
async function vehicleRecipients(client: Tx, vehicleId: string) {
  const users = await client.user.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        { role: "SUPER_ADMIN" },
        { vehicleAccessGrants: { some: { vehicleId } } },
      ],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });

  return users.map((user) => user.id);
}

/**
 * Recomputes and sends the reminders of one vehicle in one transaction.
 * Lock order matches every other write (user → vehicle), so a correction
 * cannot interleave between the recalculation and the send.
 */
export async function syncVehicleReminders(
  transaction: Tx,
  vehicle: { id: string; name: string },
  today: BusinessDate,
  now: Date,
): Promise<ReminderJobCounts> {
  const counts = emptyCounts();
  const recipients = await vehicleRecipients(transaction, vehicle.id);

  await lockUserRows(transaction, recipients);
  await lockVehicleRow(transaction, vehicle.id);

  const lockedRecipients = await vehicleRecipients(transaction, vehicle.id);
  if (lockedRecipients.join(",") !== recipients.join(",")) {
    // A grant changed between reading and locking: retry on the next run.
    throw new RecipientsChangedError();
  }

  const current = await transaction.vehicle.findUnique({
    where: { id: vehicle.id },
    select: { status: true },
  });
  if (current?.status !== "ACTIVE") return counts;

  // M12: warranty / package expiry reminders, same locks and transaction.
  Object.assign(
    counts,
    await syncVehicleExpiries(transaction, vehicle, recipients, today, now),
  );

  const { plans } = await loadVehiclePlans(transaction, vehicle.id, today);
  const planByRule = new Map<string, VehiclePlan>(
    plans.map((plan) => [plan.ruleId, plan]),
  );
  const expected = plans.flatMap((plan) => expectedReminders(plan));
  const expectedByKey = new Map<string, ExpectedReminder>(
    expected.map((item) => [item.dedupeKey, item]),
  );

  const stored = await transaction.maintenanceReminder.findMany({
    where: {
      vehicleId: vehicle.id,
      OR: [
        { status: { in: ["PENDING", "SENT"] } },
        { dedupeKey: { in: [...expectedByKey.keys()] } },
      ],
    },
    select: { id: true, dedupeKey: true, status: true },
  });

  const sync = planReminderSync({
    expected,
    stored,
    isDue: (item) =>
      reminderIsDue(
        item,
        today,
        planByRule.get(item.ruleId)?.plan.kmRemaining ?? null,
      ),
  });

  if (sync.cancel.length > 0) {
    const result = await transaction.maintenanceReminder.updateMany({
      where: { id: { in: sync.cancel }, status: "PENDING" },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: "RECALCULATED",
      },
    });
    counts.cancelled = result.count;
  }

  if (sync.restore.length > 0) {
    const result = await transaction.maintenanceReminder.updateMany({
      where: { id: { in: sync.restore }, status: "CANCELLED" },
      data: { status: "PENDING", cancelledAt: null, cancelReason: null },
    });
    counts.restored = result.count;
  }

  if (sync.create.length > 0) {
    const result = await transaction.maintenanceReminder.createMany({
      data: sync.create.map((item) => ({
        vehicleId: vehicle.id,
        ruleId: item.ruleId,
        direction: item.direction,
        dueDate:
          item.dueDate === null ? null : businessDateToDateColumn(item.dueDate),
        dueKm: item.dueKm,
        offsetValue: item.offsetValue,
        scheduledOn:
          item.scheduledOn === null
            ? null
            : businessDateToDateColumn(item.scheduledOn),
        dedupeKey: item.dedupeKey,
      })),
      skipDuplicates: true,
    });
    counts.created = result.count;
  }

  if (sync.skip.length > 0) {
    const result = await transaction.maintenanceReminder.updateMany({
      where: { dedupeKey: { in: sync.skip }, status: "PENDING" },
      data: { status: "SKIPPED" },
    });
    counts.skipped = result.count;
  }

  for (const key of sync.send) {
    const item = expectedByKey.get(key)!;
    const plan = planByRule.get(item.ruleId)!;
    const reminder = await transaction.maintenanceReminder.findUnique({
      where: { dedupeKey: key },
      select: { id: true, status: true },
    });
    if (!reminder || reminder.status !== "PENDING") continue;

    await transaction.maintenanceReminder.update({
      where: { id: reminder.id },
      data: { status: "SENT", sentAt: now },
    });
    counts.sent += 1;

    const message = reminderMessage({
      vehicleName: vehicle.name,
      itemName: plan.itemName,
      direction: item.direction,
      plan: plan.plan,
    });
    const created = await transaction.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        reminderId: reminder.id,
        title: message.title,
        body: message.body,
      })),
      skipDuplicates: true,
    });
    counts.notifications += created.count;
  }

  return counts;
}

/** Takes the single-runner lease, or reports that another run holds it. */
async function acquireLease(
  holder: string,
  now: Date,
  options: {
    trigger: "SCHEDULED" | "MANUAL";
    triggeredByUserId: string | null;
  },
): Promise<string | null> {
  return getPrismaClient().$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT \`name\` FROM \`JobLease\`
      WHERE \`name\` = ${REMINDER_JOB_NAME}
      FOR UPDATE
    `;
    const lease = await transaction.jobLease.findUnique({
      where: { name: REMINDER_JOB_NAME },
    });

    if (
      lease?.leaseUntil &&
      lease.leaseUntil > now &&
      lease.holder !== holder
    ) {
      return null;
    }

    const leaseUntil = new Date(now.getTime() + REMINDER_LEASE_MS);
    await transaction.jobLease.upsert({
      where: { name: REMINDER_JOB_NAME },
      create: { name: REMINDER_JOB_NAME, holder, leaseUntil },
      update: { holder, leaseUntil },
    });

    const run = await transaction.jobRun.create({
      data: {
        jobName: REMINDER_JOB_NAME,
        trigger: options.trigger,
        triggeredByUserId: options.triggeredByUserId,
      },
      select: { id: true },
    });

    return run.id;
  });
}

async function extendLease(holder: string, now: Date) {
  await getPrismaClient().jobLease.updateMany({
    where: { name: REMINDER_JOB_NAME, holder },
    data: { leaseUntil: new Date(now.getTime() + REMINDER_LEASE_MS) },
  });
}

async function releaseLease(holder: string) {
  await getPrismaClient().jobLease.updateMany({
    where: { name: REMINDER_JOB_NAME, holder },
    data: { holder: null, leaseUntil: null },
  });
}

/**
 * One run of the reminder job over every active vehicle. Each vehicle is
 * its own transaction: one failure is recorded and retried next run without
 * stopping the others. Runs never overlap (database lease).
 */
export async function runReminderJob(options: {
  trigger: "SCHEDULED" | "MANUAL";
  triggeredByUserId?: string | null;
  holder?: string;
  now?: () => Date;
}): Promise<ReminderJobResult> {
  const clock = options.now ?? (() => new Date());
  const holder = options.holder ?? newLeaseHolder();
  const runId = await acquireLease(holder, clock(), {
    trigger: options.trigger,
    triggeredByUserId: options.triggeredByUserId ?? null,
  });

  if (runId === null) return { status: "BUSY" };

  const counts = emptyCounts();
  let vehicleCount = 0;
  let failedVehicles = 0;
  let status: "SUCCEEDED" | "PARTIAL" | "FAILED" = "SUCCEEDED";

  try {
    const vehicles = await getPrismaClient().vehicle.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, name: true },
      orderBy: { id: "asc" },
    });
    vehicleCount = vehicles.length;

    for (const vehicle of vehicles) {
      const now = clock();
      try {
        const result = await getPrismaClient().$transaction((transaction) =>
          syncVehicleReminders(transaction, vehicle, businessToday(now), now),
        );
        for (const key of Object.keys(counts) as (keyof ReminderJobCounts)[]) {
          counts[key] += result[key];
        }
      } catch (error) {
        failedVehicles += 1;
        // Only the vehicle ID and the error class: never record contents.
        console.error(
          `Reminder sync failed for vehicle ${vehicle.id}: ${
            error instanceof Error ? error.constructor.name : "unknown"
          }`,
        );
      }
      await extendLease(holder, clock());
    }

    if (failedVehicles > 0) {
      status = failedVehicles === vehicleCount ? "FAILED" : "PARTIAL";
    }
  } catch {
    status = "FAILED";
    console.error("Reminder job failed");
  } finally {
    await getPrismaClient().jobRun.update({
      where: { id: runId },
      data: {
        status,
        finishedAt: clock(),
        vehicleCount,
        failedVehicles,
        counts,
      },
    });
    await releaseLease(holder);
  }

  return { status, runId, vehicleCount, failedVehicles, counts };
}
