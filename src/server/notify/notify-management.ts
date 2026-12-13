import "server-only";

import { randomBytes } from "node:crypto";

import { AuditAction, type Prisma } from "@/generated/prisma/client";
import {
  MAX_CHANNELS_PER_USER,
  TEST_MESSAGE_BODY,
  TEST_MESSAGE_TITLE,
  type NotifyChannelDto,
} from "@/lib/notify-types";
import type { HttpTransport } from "@/server/ai/secure-http";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";
import { lockSessionRow, lockUserRow } from "@/server/db/row-locks";
import type { KnowledgeMutationContext } from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";

import { isNotifyKeyAvailable, NotifyKeyError } from "./notify-crypto";
import {
  cancelChannelDeliveries,
  runDeliveryJob,
  type DeliveryJobResult,
} from "./notify-delivery";
import { NotifyError } from "./notify-errors";
import { toChannelDto } from "./notify-queries";
import { readChannelTarget, sealChannelTarget } from "./notify-store";
import {
  ChannelTargetError,
  checkTarget,
  newWebhookSecret,
  pushEndpointHash,
  sendToTarget,
  targetHint,
  type ChannelTarget,
} from "./notify-targets";
import type { CreateChannelInput } from "./notify-validation";
import { readVapidKeys } from "./web-push";

type Tx = Prisma.TransactionClient;

/** Session and user still valid, in the project's lock order. */
async function lockNotifyActor(
  transaction: Tx,
  actor: KnowledgeMutationContext,
  options: { adminOnly: boolean } = { adminOnly: false },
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

/** Only the owner can see or change a channel; others get 404. */
async function lockOwnChannel(transaction: Tx, actorId: string, id: string) {
  await transaction.$queryRaw`
    SELECT \`id\` FROM \`NotificationChannel\` WHERE \`id\` = ${id} FOR UPDATE
  `;
  const channel = await transaction.notificationChannel.findUnique({
    where: { id },
  });
  if (!channel || channel.userId !== actorId) {
    throw new NotifyError("NOT_FOUND");
  }
  return channel;
}

function audit(
  transaction: Tx,
  actor: KnowledgeMutationContext,
  action: AuditAction,
  channelId: string | null,
  metadata: Record<string, string | number | boolean | null>,
) {
  return appendAuditLog(
    {
      actorUserId: actor.userId,
      action,
      targetType: "NotificationChannel",
      targetId: channelId,
      metadata,
      ipAddress: actor.ipAddress,
    },
    transaction,
  );
}

function targetOf(input: CreateChannelInput): ChannelTarget {
  switch (input.kind) {
    case "BARK":
      return {
        kind: "BARK",
        serverUrl: input.serverUrl.replace(/\/+$/, ""),
        deviceKey: input.deviceKey,
      };
    case "WECOM_BOT":
      return { kind: "WECOM_BOT", url: input.url };
    case "WEBHOOK":
      return { kind: "WEBHOOK", url: input.url, secret: newWebhookSecret() };
    case "WEB_PUSH":
      return {
        kind: "WEB_PUSH",
        endpoint: input.subscription.endpoint,
        p256dh: input.subscription.keys.p256dh,
        auth: input.subscription.keys.auth,
      };
  }
}

/**
 * Adds a channel for the actor. The target is checked (https, public
 * address or server allowlist, known push services) and encrypted. A
 * webhook's signing secret is returned once and never shown again.
 */
export async function createChannel(
  actor: KnowledgeMutationContext,
  input: CreateChannelInput,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): Promise<{ channel: NotifyChannelDto; webhookSecret: string | null }> {
  if (!isNotifyKeyAvailable(env)) throw new NotifyError("KEY_UNAVAILABLE");
  if (input.kind === "WEB_PUSH" && !readVapidKeys(env)) {
    throw new NotifyError("PUSH_UNCONFIGURED");
  }
  const target = targetOf(input);
  try {
    checkTarget(target, env);
  } catch (error) {
    if (error instanceof ChannelTargetError) {
      throw new NotifyError("INVALID_TARGET", error.code);
    }
    throw error;
  }
  const sealed = sealChannelTarget(target, env);
  const endpointHash =
    target.kind === "WEB_PUSH" ? pushEndpointHash(target.endpoint) : null;

  return getPrismaClient().$transaction(async (transaction) => {
    await lockNotifyActor(transaction, actor);

    if (endpointHash) {
      const existing = await transaction.notificationChannel.findUnique({
        where: { endpointHash },
      });
      if (existing && existing.userId === actor.userId) {
        // The same browser subscribing again: keep the existing channel.
        return { channel: toChannelDto(existing), webhookSecret: null };
      }
      if (existing) {
        // The device now belongs to whoever is signed in on it.
        await transaction.notificationChannel.update({
          where: { id: existing.id },
          data: {
            status: "DISABLED",
            disabledAt: now,
            disabledReason: "DEVICE_REASSIGNED",
            endpointHash: null,
          },
        });
        await cancelChannelDeliveries(
          transaction,
          existing.id,
          "CHANNEL_DISABLED",
        );
      }
    }

    const count = await transaction.notificationChannel.count({
      where: { userId: actor.userId, status: { not: "DISABLED" } },
    });
    if (count >= MAX_CHANNELS_PER_USER) {
      throw new NotifyError("TOO_MANY_CHANNELS");
    }

    const channel = await transaction.notificationChannel.create({
      data: {
        userId: actor.userId,
        kind: target.kind,
        label: input.label,
        ...sealed,
        hint: targetHint(target).slice(0, 120),
        endpointHash,
        showDetails: input.showDetails,
      },
    });
    await audit(
      transaction,
      actor,
      AuditAction.NOTIFY_CHANNEL_CREATED,
      channel.id,
      {
        kind: channel.kind,
        showDetails: channel.showDetails,
      },
    );
    return {
      channel: toChannelDto(channel),
      webhookSecret: target.kind === "WEBHOOK" ? target.secret : null,
    };
  });
}

export async function updateChannel(
  actor: KnowledgeMutationContext,
  id: string,
  input: { showDetails?: boolean; resume?: true },
): Promise<NotifyChannelDto> {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockNotifyActor(transaction, actor);
    const channel = await lockOwnChannel(transaction, actor.userId, id);
    if (channel.status === "DISABLED")
      throw new NotifyError("CHANNEL_DISABLED");
    if (input.resume && channel.status !== "PAUSED") {
      throw new NotifyError("NOT_PAUSED");
    }
    const updated = await transaction.notificationChannel.update({
      where: { id },
      data: {
        ...(input.showDetails === undefined
          ? {}
          : { showDetails: input.showDetails }),
        ...(input.resume ? { status: "ACTIVE", failureCount: 0 } : {}),
      },
    });
    await audit(transaction, actor, AuditAction.NOTIFY_CHANNEL_UPDATED, id, {
      kind: updated.kind,
      showDetails: updated.showDetails,
      resumed: input.resume === true,
    });
    return toChannelDto(updated);
  });
}

async function disableLocked(
  transaction: Tx,
  actor: KnowledgeMutationContext,
  id: string,
  reason: "USER" | "LOGGED_OUT",
  now: Date,
) {
  await transaction.notificationChannel.update({
    where: { id },
    data: {
      status: "DISABLED",
      disabledAt: now,
      disabledReason: reason,
      endpointHash: null,
    },
  });
  const cancelled = await cancelChannelDeliveries(
    transaction,
    id,
    "CHANNEL_DISABLED",
  );
  await audit(transaction, actor, AuditAction.NOTIFY_CHANNEL_DISABLED, id, {
    reason,
    cancelled,
  });
}

/** Disabling is final: unsent deliveries are cancelled at once. */
export async function disableChannel(
  actor: KnowledgeMutationContext,
  id: string,
  now: Date = new Date(),
): Promise<void> {
  await getPrismaClient().$transaction(async (transaction) => {
    await lockNotifyActor(transaction, actor);
    const channel = await lockOwnChannel(transaction, actor.userId, id);
    if (channel.status === "DISABLED") return;
    await disableLocked(transaction, actor, id, "USER", now);
  });
}

/**
 * Logout on a device: the browser sends its push endpoint so this device's
 * channel stops at once. Unknown endpoints and other users' channels are
 * ignored (no information leaks either way).
 */
export async function revokePushEndpoint(
  actor: KnowledgeMutationContext,
  endpoint: string,
  now: Date = new Date(),
): Promise<{ revoked: boolean }> {
  const endpointHash = pushEndpointHash(endpoint);
  return getPrismaClient().$transaction(async (transaction) => {
    await lockNotifyActor(transaction, actor);
    const channel = await transaction.notificationChannel.findUnique({
      where: { endpointHash },
      select: { id: true, userId: true, status: true },
    });
    if (!channel || channel.userId !== actor.userId) return { revoked: false };
    await lockOwnChannel(transaction, actor.userId, channel.id);
    await disableLocked(transaction, actor, channel.id, "LOGGED_OUT", now);
    return { revoked: true };
  });
}

/**
 * Sends a fixed test message now (never real notification content). The
 * result is audited with its code only.
 */
export async function testChannel(
  actor: KnowledgeMutationContext,
  id: string,
  options: {
    env?: NodeJS.ProcessEnv;
    transport?: HttpTransport;
    now?: Date;
  } = {},
): Promise<{ ok: boolean; code: string | null }> {
  const env = options.env ?? process.env;
  const now = options.now ?? new Date();
  const channel = await getPrismaClient().$transaction(async (transaction) => {
    await lockNotifyActor(transaction, actor);
    return lockOwnChannel(transaction, actor.userId, id);
  });
  if (channel.status === "DISABLED") throw new NotifyError("CHANNEL_DISABLED");

  let result: { ok: boolean; code: string | null };
  try {
    const target = readChannelTarget(channel, env);
    const sent = await sendToTarget(
      target,
      {
        title: TEST_MESSAGE_TITLE,
        body: TEST_MESSAGE_BODY,
        url: `${(env.APP_URL ?? "").replace(/\/+$/, "")}/dashboard/notifications/channels`,
      },
      `test-${randomBytes(8).toString("hex")}`,
      { now, env, transport: options.transport },
    );
    result = sent.ok
      ? { ok: true, code: null }
      : { ok: false, code: sent.code };
  } catch (error) {
    result = {
      ok: false,
      code:
        error instanceof NotifyKeyError ? "KEY_UNAVAILABLE" : "NETWORK_ERROR",
    };
  }

  await getPrismaClient().$transaction((transaction) =>
    audit(transaction, actor, AuditAction.NOTIFY_CHANNEL_TESTED, id, {
      kind: channel.kind,
      ok: result.ok,
      code: result.code,
    }),
  );
  return result;
}

/** Super admin "send now": the same job and lease as the command. */
export async function triggerDeliveryJob(
  actor: KnowledgeMutationContext,
): Promise<DeliveryJobResult> {
  await getPrismaClient().$transaction((transaction) =>
    lockNotifyActor(transaction, actor, { adminOnly: true }),
  );
  const result = await runDeliveryJob({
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
            ? { job: "notification-delivery", status: "BUSY" }
            : {
                job: "notification-delivery",
                status: result.status,
                sent: result.counts.sent,
                failed: result.counts.failed,
              },
        ipAddress: actor.ipAddress,
      },
      transaction,
    ),
  );
  return result;
}
