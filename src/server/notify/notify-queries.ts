import "server-only";

import type {
  NotifyChannelDto,
  NotifyChannelsPageDto,
} from "@/lib/notify-types";
import { getPrismaClient } from "@/server/db/prisma";
import type { KnowledgeViewer } from "@/server/knowledge/knowledge-actor";

import { isNotifyKeyAvailable } from "./notify-crypto";
import { readVapidKeys } from "./web-push";

type ChannelRow = {
  id: string;
  kind: NotifyChannelDto["kind"];
  label: string;
  hint: string;
  showDetails: boolean;
  status: NotifyChannelDto["status"];
  failureCount: number;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  disabledAt: Date | null;
  disabledReason: string | null;
  createdAt: Date;
};

/** Never includes the encrypted target or anything derived from it. */
export function toChannelDto(channel: ChannelRow): NotifyChannelDto {
  return {
    id: channel.id,
    kind: channel.kind,
    label: channel.label,
    hint: channel.hint,
    showDetails: channel.showDetails,
    status: channel.status,
    failureCount: channel.failureCount,
    lastSuccessAt: channel.lastSuccessAt?.toISOString() ?? null,
    lastFailureAt: channel.lastFailureAt?.toISOString() ?? null,
    disabledAt: channel.disabledAt?.toISOString() ?? null,
    disabledReason: channel.disabledReason,
    createdAt: channel.createdAt.toISOString(),
  };
}

const CHANNEL_SELECT = {
  id: true,
  kind: true,
  label: true,
  hint: true,
  showDetails: true,
  status: true,
  failureCount: true,
  lastSuccessAt: true,
  lastFailureAt: true,
  disabledAt: true,
  disabledReason: true,
  createdAt: true,
} as const;

/** The viewer's own channels and their recent deliveries only. */
export async function getNotifyChannelsPage(
  viewer: Pick<KnowledgeViewer, "id">,
  env: NodeJS.ProcessEnv = process.env,
): Promise<NotifyChannelsPageDto> {
  const prisma = getPrismaClient();
  const [channels, deliveries] = await Promise.all([
    prisma.notificationChannel.findMany({
      where: { userId: viewer.id },
      select: CHANNEL_SELECT,
      orderBy: [{ createdAt: "desc" }],
      take: 50,
    }),
    prisma.notificationDelivery.findMany({
      where: { channel: { userId: viewer.id } },
      select: {
        id: true,
        channelId: true,
        status: true,
        attempts: true,
        lastError: true,
        cancelReason: true,
        sentAt: true,
        createdAt: true,
        channel: { select: { label: true } },
        notification: { select: { title: true } },
      },
      orderBy: [{ createdAt: "desc" }],
      take: 30,
    }),
  ]);
  const vapid = readVapidKeys(env);

  return {
    channels: channels.map(toChannelDto),
    deliveries: deliveries.map((delivery) => ({
      id: delivery.id,
      channelId: delivery.channelId,
      channelLabel: delivery.channel.label,
      title: delivery.notification.title,
      status: delivery.status,
      attempts: delivery.attempts,
      lastError: delivery.lastError,
      cancelReason: delivery.cancelReason,
      sentAt: delivery.sentAt?.toISOString() ?? null,
      createdAt: delivery.createdAt.toISOString(),
    })),
    available: {
      masterKey: isNotifyKeyAvailable(env),
      webPush: vapid !== null,
      vapidPublicKey: vapid?.publicKey ?? null,
    },
  };
}
