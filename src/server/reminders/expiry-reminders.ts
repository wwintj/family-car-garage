import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  businessDateToDateColumn,
  dateColumnToBusinessDate,
  type BusinessDate,
} from "@/lib/business-date";
import {
  expectedExpiryReminders,
  expiryIsDue,
  expiryMessage,
  type ExpiryTerm,
} from "@/lib/expiry-reminders";
import {
  planReminderSync,
  type ExpectedReminder,
} from "@/lib/maintenance-reminders";

type Tx = Prisma.TransactionClient;

export type ExpirySyncCounts = {
  expiryCreated: number;
  expiryCancelled: number;
  expirySent: number;
  expiryNotifications: number;
};

/** Latest version of every warranty and package of one vehicle. */
async function loadTerms(transaction: Tx, vehicleId: string) {
  const [policies, packages] = await Promise.all([
    transaction.warrantyPolicy.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { title: true, endsOn: true, isVoided: true },
        },
      },
    }),
    transaction.servicePackage.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { name: true, validUntil: true, isVoided: true },
        },
      },
    }),
  ]);

  const terms: ExpiryTerm[] = [];
  for (const policy of policies) {
    const latest = policy.versions[0];
    if (!latest) continue;
    terms.push({
      sourceKind: "WARRANTY",
      sourceId: policy.id,
      title: latest.title,
      endsOn: latest.endsOn ? dateColumnToBusinessDate(latest.endsOn) : null,
      isVoided: latest.isVoided,
    });
  }
  for (const item of packages) {
    const latest = item.versions[0];
    if (!latest) continue;
    terms.push({
      sourceKind: "PACKAGE",
      sourceId: item.id,
      title: latest.name,
      endsOn: latest.validUntil
        ? dateColumnToBusinessDate(latest.validUntil)
        : null,
      isVoided: latest.isVoided,
    });
  }
  return terms;
}

/**
 * M12 (V5): warranty and package expiry reminders of one vehicle, inside the
 * reminder job's per-vehicle transaction (locks already held). Same rules as
 * maintenance reminders: pending reminders a correction made obsolete are
 * cancelled before anything is sent; sent ones are never touched; only the
 * closest due threshold of each end date is sent.
 */
export async function syncVehicleExpiries(
  transaction: Tx,
  vehicle: { id: string; name: string },
  recipients: readonly string[],
  today: BusinessDate,
  now: Date,
): Promise<ExpirySyncCounts> {
  const counts: ExpirySyncCounts = {
    expiryCreated: 0,
    expiryCancelled: 0,
    expirySent: 0,
    expiryNotifications: 0,
  };
  const terms = await loadTerms(transaction, vehicle.id);
  const termById = new Map(terms.map((term) => [term.sourceId, term]));
  const expected = terms.flatMap((term) =>
    expectedExpiryReminders(term, today),
  );
  const expectedByKey = new Map<string, ExpectedReminder>(
    expected.map((item) => [item.dedupeKey, item]),
  );

  const stored = await transaction.expiryReminder.findMany({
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
    isDue: (item) => expiryIsDue(item, today),
  });

  if (sync.cancel.length > 0) {
    const result = await transaction.expiryReminder.updateMany({
      where: { id: { in: sync.cancel }, status: "PENDING" },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: "RECALCULATED",
      },
    });
    counts.expiryCancelled = result.count;
  }
  if (sync.restore.length > 0) {
    await transaction.expiryReminder.updateMany({
      where: { id: { in: sync.restore }, status: "CANCELLED" },
      data: { status: "PENDING", cancelledAt: null, cancelReason: null },
    });
  }
  if (sync.create.length > 0) {
    const result = await transaction.expiryReminder.createMany({
      data: sync.create.map((item) => ({
        vehicleId: vehicle.id,
        sourceKind: termById.get(item.ruleId)!.sourceKind,
        sourceId: item.ruleId,
        dueDate: businessDateToDateColumn(item.dueDate!),
        offsetDays: item.offsetValue,
        scheduledOn: businessDateToDateColumn(item.scheduledOn!),
        dedupeKey: item.dedupeKey,
      })),
      skipDuplicates: true,
    });
    counts.expiryCreated = result.count;
  }
  if (sync.skip.length > 0) {
    await transaction.expiryReminder.updateMany({
      where: { dedupeKey: { in: sync.skip }, status: "PENDING" },
      data: { status: "SKIPPED" },
    });
  }

  for (const key of sync.send) {
    const item = expectedByKey.get(key)!;
    const term = termById.get(item.ruleId)!;
    const reminder = await transaction.expiryReminder.findUnique({
      where: { dedupeKey: key },
      select: { id: true, status: true },
    });
    if (!reminder || reminder.status !== "PENDING") continue;

    await transaction.expiryReminder.update({
      where: { id: reminder.id },
      data: { status: "SENT", sentAt: now },
    });
    counts.expirySent += 1;

    const message = expiryMessage({
      vehicleName: vehicle.name,
      sourceKind: term.sourceKind,
      title: term.title,
      endsOn: item.dueDate!,
      today,
    });
    const created = await transaction.notification.createMany({
      data: recipients.map((userId) => ({
        userId,
        expiryId: reminder.id,
        title: message.title.slice(0, 200),
        body: message.body,
      })),
      skipDuplicates: true,
    });
    counts.expiryNotifications += created.count;
  }

  return counts;
}
