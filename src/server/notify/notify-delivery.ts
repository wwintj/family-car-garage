import "server-only";

import { randomBytes } from "node:crypto";

import {
  DELIVERY_JOB_NAME,
  FORWARD_WINDOW_MS,
  MAX_ATTEMPTS,
  nextAttemptDelay,
  outgoingMessage,
  PAUSE_AFTER_FAILURES,
  STALE_CLAIM_MS,
} from "@/lib/notify-types";
import type { HttpTransport } from "@/server/ai/secure-http";
import { getPrismaClient } from "@/server/db/prisma";

import { NotifyKeyError } from "./notify-crypto";
import { readChannelTarget } from "./notify-store";
import { sendToTarget, type SendResult } from "./notify-targets";

export const DELIVERY_LEASE_MS = 10 * 60 * 1000;
const BATCH = 100;

export type DeliveryJobCounts = {
  enqueued: number;
  sent: number;
  retried: number;
  failed: number;
  cancelled: number;
  released: number;
};

export type DeliveryJobResult =
  | { status: "BUSY" }
  | {
      status: "SUCCEEDED" | "PARTIAL" | "FAILED";
      runId: string;
      counts: DeliveryJobCounts;
    };

export type DeliveryOptions = {
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
  transport?: HttpTransport;
};

function emptyCounts(): DeliveryJobCounts {
  return {
    enqueued: 0,
    sent: 0,
    retried: 0,
    failed: 0,
    cancelled: 0,
    released: 0,
  };
}

export function newDeliveryHolder(): string {
  return `${process.pid}-${randomBytes(6).toString("hex")}`;
}

/**
 * Outbox fill: every in-app notification of a channel's owner, created
 * after the channel and within the forwarding window, gets one delivery
 * per active channel. The unique key makes this idempotent.
 */
export async function enqueueDeliveries(now: Date): Promise<number> {
  const prisma = getPrismaClient();
  const channels = await prisma.notificationChannel.findMany({
    where: { status: "ACTIVE", user: { status: "ACTIVE" } },
    select: { id: true, userId: true, createdAt: true },
  });
  const windowStart = new Date(now.getTime() - FORWARD_WINDOW_MS);
  let created = 0;

  for (const channel of channels) {
    const since =
      channel.createdAt > windowStart ? channel.createdAt : windowStart;
    const notifications = await prisma.notification.findMany({
      where: {
        userId: channel.userId,
        createdAt: { gte: since },
        deliveries: { none: { channelId: channel.id } },
      },
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    if (notifications.length === 0) continue;
    const result = await prisma.notificationDelivery.createMany({
      data: notifications.map((notification) => ({
        notificationId: notification.id,
        channelId: channel.id,
      })),
      skipDuplicates: true,
    });
    created += result.count;
  }
  return created;
}

/** Cancels every unfinished delivery of a channel (disable / pause). */
export async function cancelChannelDeliveries(
  client: Pick<ReturnType<typeof getPrismaClient>, "notificationDelivery">,
  channelId: string,
  reason: string,
): Promise<number> {
  const result = await client.notificationDelivery.updateMany({
    where: { channelId, status: { in: ["PENDING", "SENDING"] } },
    data: { status: "CANCELLED", cancelReason: reason },
  });
  return result.count;
}

type Outcome = "SENT" | "RETRIED" | "FAILED" | "CANCELLED";

async function cancel(id: string, reason: string): Promise<Outcome> {
  await getPrismaClient().notificationDelivery.updateMany({
    where: { id, status: "SENDING" },
    data: { status: "CANCELLED", cancelReason: reason },
  });
  return "CANCELLED";
}

/** Sends one claimed delivery, re-checking who may still receive it. */
async function sendClaimed(
  deliveryId: string,
  attempts: number,
  now: Date,
  options: DeliveryOptions,
): Promise<Outcome> {
  const prisma = getPrismaClient();
  const delivery = await prisma.notificationDelivery.findUnique({
    where: { id: deliveryId },
    select: {
      channel: {
        select: {
          id: true,
          kind: true,
          status: true,
          showDetails: true,
          failureCount: true,
          ciphertext: true,
          iv: true,
          authTag: true,
          keyId: true,
        },
      },
      notification: {
        select: {
          title: true,
          body: true,
          createdAt: true,
          user: { select: { id: true, role: true, status: true } },
          reminder: { select: { vehicleId: true } },
          expiry: { select: { vehicleId: true } },
        },
      },
    },
  });
  if (!delivery) return "CANCELLED";
  const { channel, notification } = delivery;

  if (notification.user.status !== "ACTIVE") {
    return cancel(deliveryId, "USER_INACTIVE");
  }
  if (channel.status === "DISABLED") {
    return cancel(deliveryId, "CHANNEL_DISABLED");
  }
  if (channel.status === "PAUSED") {
    return cancel(deliveryId, "CHANNEL_PAUSED");
  }
  if (now.getTime() - notification.createdAt.getTime() > FORWARD_WINDOW_MS) {
    return cancel(deliveryId, "EXPIRED");
  }

  const vehicleId =
    notification.reminder?.vehicleId ?? notification.expiry?.vehicleId ?? null;
  if (vehicleId === null) return cancel(deliveryId, "ACCESS_REVOKED");
  if (notification.user.role !== "SUPER_ADMIN") {
    const grant = await prisma.vehicleAccess.findFirst({
      where: { vehicleId, userId: notification.user.id },
      select: { id: true },
    });
    if (!grant) return cancel(deliveryId, "ACCESS_REVOKED");
  }

  const env = options.env ?? process.env;
  let result: SendResult;
  try {
    const target = readChannelTarget(channel, env);
    result = await sendToTarget(
      target,
      outgoingMessage({
        showDetails: channel.showDetails,
        title: notification.title,
        body: notification.body,
        appUrl: env.APP_URL ?? "",
      }),
      deliveryId,
      { now, env, transport: options.transport },
    );
  } catch (error) {
    result = {
      ok: false,
      code:
        error instanceof NotifyKeyError ? "KEY_UNAVAILABLE" : "NETWORK_ERROR",
      permanent: false,
    };
  }

  if (result.ok) {
    await prisma.$transaction([
      prisma.notificationDelivery.updateMany({
        where: { id: deliveryId, status: "SENDING" },
        data: { status: "SENT", sentAt: now, lastError: null },
      }),
      prisma.notificationChannel.updateMany({
        where: { id: channel.id, status: { not: "DISABLED" } },
        data: { failureCount: 0, lastSuccessAt: now },
      }),
    ]);
    return "SENT";
  }

  const delay = nextAttemptDelay(attempts);
  const final = result.permanent || attempts >= MAX_ATTEMPTS || delay === null;
  await prisma.notificationDelivery.updateMany({
    where: { id: deliveryId, status: "SENDING" },
    data: final
      ? { status: "FAILED", lastError: result.code }
      : {
          status: "PENDING",
          lastError: result.code,
          nextAttemptAt: new Date(now.getTime() + (delay ?? 0)),
        },
  });

  const failures = channel.failureCount + 1;
  if (result.code === "GONE" && channel.kind === "WEB_PUSH") {
    await prisma.$transaction(async (transaction) => {
      const updated = await transaction.notificationChannel.updateMany({
        where: { id: channel.id, status: { not: "DISABLED" } },
        data: {
          status: "DISABLED",
          disabledAt: now,
          disabledReason: "GONE",
          // Frees the endpoint so the same browser can subscribe again.
          endpointHash: null,
          failureCount: failures,
          lastFailureAt: now,
        },
      });
      if (updated.count > 0) {
        await cancelChannelDeliveries(
          transaction,
          channel.id,
          "CHANNEL_DISABLED",
        );
      }
    });
  } else if (failures >= PAUSE_AFTER_FAILURES) {
    await prisma.$transaction(async (transaction) => {
      const updated = await transaction.notificationChannel.updateMany({
        where: { id: channel.id, status: "ACTIVE" },
        data: { status: "PAUSED", failureCount: failures, lastFailureAt: now },
      });
      if (updated.count > 0) {
        await cancelChannelDeliveries(
          transaction,
          channel.id,
          "CHANNEL_PAUSED",
        );
      }
    });
  } else {
    await prisma.notificationChannel.updateMany({
      where: { id: channel.id, status: { not: "DISABLED" } },
      data: { failureCount: failures, lastFailureAt: now },
    });
  }
  return final ? "FAILED" : "RETRIED";
}

async function acquireLease(
  holder: string,
  now: Date,
  trigger: "SCHEDULED" | "MANUAL",
  triggeredByUserId: string | null,
): Promise<string | null> {
  return getPrismaClient().$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT \`name\` FROM \`JobLease\`
      WHERE \`name\` = ${DELIVERY_JOB_NAME}
      FOR UPDATE
    `;
    const lease = await transaction.jobLease.findUnique({
      where: { name: DELIVERY_JOB_NAME },
    });
    if (
      lease?.leaseUntil &&
      lease.leaseUntil > now &&
      lease.holder !== holder
    ) {
      return null;
    }
    const leaseUntil = new Date(now.getTime() + DELIVERY_LEASE_MS);
    await transaction.jobLease.upsert({
      where: { name: DELIVERY_JOB_NAME },
      create: { name: DELIVERY_JOB_NAME, holder, leaseUntil },
      update: { holder, leaseUntil },
    });
    const run = await transaction.jobRun.create({
      data: { jobName: DELIVERY_JOB_NAME, trigger, triggeredByUserId },
      select: { id: true },
    });
    return run.id;
  });
}

/**
 * One run of the delivery job: fill the outbox, put back interrupted
 * claims, then send what is due. At-least-once: a crash between the send
 * and the status update can repeat one message (receivers get the delivery
 * ID to drop duplicates). Runs never overlap (database lease).
 */
export async function runDeliveryJob(
  options: DeliveryOptions & {
    trigger: "SCHEDULED" | "MANUAL";
    triggeredByUserId?: string | null;
    holder?: string;
  },
): Promise<DeliveryJobResult> {
  const clock = options.now ?? (() => new Date());
  const holder = options.holder ?? newDeliveryHolder();
  const prisma = getPrismaClient();
  const runId = await acquireLease(
    holder,
    clock(),
    options.trigger,
    options.triggeredByUserId ?? null,
  );
  if (runId === null) return { status: "BUSY" };

  const counts = emptyCounts();
  let status: "SUCCEEDED" | "PARTIAL" | "FAILED" = "SUCCEEDED";
  let errors = 0;

  try {
    counts.enqueued = await enqueueDeliveries(clock());

    const staleBefore = new Date(clock().getTime() - STALE_CLAIM_MS);
    const released = await prisma.notificationDelivery.updateMany({
      where: { status: "SENDING", claimedAt: { lt: staleBefore } },
      data: { status: "PENDING", claimedAt: null },
    });
    counts.released = released.count;

    const due = await prisma.notificationDelivery.findMany({
      where: { status: "PENDING", nextAttemptAt: { lte: clock() } },
      select: { id: true, attempts: true },
      orderBy: { nextAttemptAt: "asc" },
      take: BATCH,
    });

    for (const item of due) {
      const now = clock();
      const claimed = await prisma.notificationDelivery.updateMany({
        where: { id: item.id, status: "PENDING" },
        data: {
          status: "SENDING",
          claimedAt: now,
          attempts: { increment: 1 },
        },
      });
      if (claimed.count === 0) continue;
      try {
        const outcome = await sendClaimed(
          item.id,
          item.attempts + 1,
          now,
          options,
        );
        if (outcome === "SENT") counts.sent += 1;
        else if (outcome === "RETRIED") counts.retried += 1;
        else if (outcome === "FAILED") counts.failed += 1;
        else counts.cancelled += 1;
      } catch (error) {
        errors += 1;
        // Only the delivery ID and the error class: never contents.
        console.error(
          `Notification delivery ${item.id} failed: ${
            error instanceof Error ? error.constructor.name : "unknown"
          }`,
        );
      }
      await prisma.jobLease.updateMany({
        where: { name: DELIVERY_JOB_NAME, holder },
        data: { leaseUntil: new Date(clock().getTime() + DELIVERY_LEASE_MS) },
      });
    }
    if (errors > 0) status = errors === due.length ? "FAILED" : "PARTIAL";
  } catch {
    status = "FAILED";
    console.error("Notification delivery job failed");
  } finally {
    await prisma.jobRun.update({
      where: { id: runId },
      data: { status, finishedAt: clock(), counts },
    });
    await prisma.jobLease.updateMany({
      where: { name: DELIVERY_JOB_NAME, holder },
      data: { holder: null, leaseUntil: null },
    });
  }

  return { status, runId, counts };
}
