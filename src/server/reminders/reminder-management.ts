import "server-only";

import { AuditAction, type Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";
import { lockSessionRow, lockUserRow } from "@/server/db/row-locks";
import type { KnowledgeMutationContext } from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";

import { runReminderJob, type ReminderJobResult } from "./reminder-job";

/** Session and user still valid, in the project's lock order. */
async function lockReminderActor(
  transaction: Prisma.TransactionClient,
  actor: KnowledgeMutationContext,
  options: { adminOnly: boolean },
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);

  const [session, user] = await Promise.all([
    transaction.session.findUnique({
      where: { id: actor.sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true },
    }),
    transaction.user.findUnique({
      where: { id: actor.userId },
      select: { role: true, status: true, mustChangePassword: true },
    }),
  ]);

  if (
    !session ||
    session.userId !== actor.userId ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  ) {
    throw new KnowledgeError("UNAUTHENTICATED");
  }

  if (!user || user.status !== "ACTIVE" || user.mustChangePassword) {
    throw new KnowledgeError("FORBIDDEN");
  }

  if (options.adminOnly && user.role !== "SUPER_ADMIN") {
    throw new KnowledgeError("FORBIDDEN");
  }
}

/**
 * Marks the actor's own notifications as read (all, or the given ones).
 * Only `readAt` changes; the database refuses anything else.
 */
export async function markNotificationsRead(
  actor: KnowledgeMutationContext,
  input: { ids: string[] | null },
  now: Date = new Date(),
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockReminderActor(transaction, actor, { adminOnly: false });

    const result = await transaction.notification.updateMany({
      where: {
        userId: actor.userId,
        readAt: null,
        ...(input.ids ? { id: { in: input.ids } } : {}),
      },
      data: { readAt: now },
    });

    return { updated: result.count };
  });
}

/** Super admin "run now": the same job and lease as the scheduled command. */
export async function triggerReminderJob(
  actor: KnowledgeMutationContext,
): Promise<ReminderJobResult> {
  await getPrismaClient().$transaction((transaction) =>
    lockReminderActor(transaction, actor, { adminOnly: true }),
  );

  const result = await runReminderJob({
    trigger: "MANUAL",
    triggeredByUserId: actor.userId,
  });

  await getPrismaClient().$transaction((transaction) =>
    appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.REMINDER_JOB_TRIGGERED,
        targetType: "JobRun",
        targetId: result.status === "BUSY" ? null : result.runId,
        metadata:
          result.status === "BUSY"
            ? { status: "BUSY" }
            : {
                status: result.status,
                vehicleCount: result.vehicleCount,
                failedVehicles: result.failedVehicles,
                sent: result.counts.sent,
                notifications: result.counts.notifications,
              },
        ipAddress: actor.ipAddress,
      },
      transaction,
    ),
  );

  return result;
}
