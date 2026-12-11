import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/auth/request-context";
import { lockSessionRow, lockUserRow } from "@/server/db/row-locks";

import { AiError } from "./ai-errors";
import { canConfigureAi } from "./ai-policy";

export type AiActorSnapshot = {
  userId: string;
  sessionId: string;
};

export type AiMutationContext = AiActorSnapshot & RequestContext;

export const AI_SETTING_ID = "global";

/**
 * Locks and re-reads the session and user inside the transaction, so a
 * revoked session, a disabled account or a role change since the request was
 * authenticated is honoured.
 */
export async function lockAndLoadAiActor(
  transaction: Prisma.TransactionClient,
  actor: AiActorSnapshot,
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
      select: {
        id: true,
        role: true,
        status: true,
        mustChangePassword: true,
      },
    }),
  ]);

  if (
    !session ||
    session.userId !== actor.userId ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date() ||
    !user
  ) {
    throw new AiError("UNAUTHENTICATED");
  }

  return user;
}

export async function lockAndRequireAiAdmin(
  transaction: Prisma.TransactionClient,
  actor: AiActorSnapshot,
) {
  const user = await lockAndLoadAiActor(transaction, actor);

  if (!canConfigureAi(user)) {
    throw new AiError("FORBIDDEN");
  }

  return user;
}

export async function lockAiSettingRow(
  transaction: Pick<Prisma.TransactionClient, "$queryRaw">,
): Promise<void> {
  await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT \`id\` FROM \`AiSetting\` WHERE \`id\` = ${AI_SETTING_ID} FOR UPDATE
  `;
}

export type AiSettingSnapshot = {
  isEnabled: boolean;
  allowMembers: boolean;
  monthlyBudget: Prisma.Decimal | null;
  budgetCurrency: string;
  perUserMonthlyRequestLimit: number | null;
  maxConcurrentPerUser: number;
};

/** Defaults used if the seeded row is missing: AI stays off. */
export const DEFAULT_AI_SETTING: AiSettingSnapshot = {
  isEnabled: false,
  allowMembers: false,
  monthlyBudget: null,
  budgetCurrency: "CNY",
  perUserMonthlyRequestLimit: null,
  maxConcurrentPerUser: 2,
};

export async function loadAiSetting(
  client: Pick<Prisma.TransactionClient, "aiSetting">,
): Promise<AiSettingSnapshot> {
  const setting = await client.aiSetting.findUnique({
    where: { id: AI_SETTING_ID },
    select: {
      isEnabled: true,
      allowMembers: true,
      monthlyBudget: true,
      budgetCurrency: true,
      perUserMonthlyRequestLimit: true,
      maxConcurrentPerUser: true,
    },
  });

  return setting ?? DEFAULT_AI_SETTING;
}
