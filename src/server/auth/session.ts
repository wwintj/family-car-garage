import "server-only";

import { cookies } from "next/headers";

import type { Prisma } from "@/generated/prisma/client";
import { getServerEnv } from "@/lib/env";
import type { RequestContext } from "@/server/auth/request-context";
import { getSessionCookieOptions } from "@/server/auth/session-cookie";
import {
  createSessionToken,
  hashSessionToken,
  isValidSessionToken,
} from "@/server/auth/session-token";
import { getPrismaClient } from "@/server/db/prisma";

const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1_000;

const sessionUserSelect = {
  id: true,
  username: true,
  displayName: true,
  role: true,
  status: true,
  mustChangePassword: true,
} satisfies Prisma.UserSelect;

const currentSessionInclude = {
  user: {
    select: sessionUserSelect,
  },
} satisfies Prisma.SessionInclude;

export type CurrentSession = Prisma.SessionGetPayload<{
  include: typeof currentSessionInclude;
}>;

type SessionWriter = Pick<Prisma.TransactionClient, "session">;

export { getSessionCookieOptions };

export async function createSession(
  userId: string,
  context: RequestContext,
  client: SessionWriter = getPrismaClient(),
) {
  const env = getServerEnv();
  const token = createSessionToken();
  const tokenHash = hashSessionToken(token);

  if (!tokenHash) {
    throw new Error("Failed to create a valid session token");
  }

  const expiresAt = new Date(
    Date.now() + env.SESSION_TTL_HOURS * 60 * 60 * 1_000,
  );

  const session = await client.session.create({
    data: {
      userId,
      tokenHash,
      expiresAt,
      ipAddress: context.ipAddress,
      userAgent: context.userAgent,
    },
  });

  return { session, token };
}

export async function getCurrentSession(): Promise<CurrentSession | null> {
  const prisma = getPrismaClient();
  const env = getServerEnv();
  const cookieStore = await cookies();
  const token = cookieStore.get(env.SESSION_COOKIE_NAME)?.value;

  if (!isValidSessionToken(token)) {
    return null;
  }

  const tokenHash = hashSessionToken(token);

  if (!tokenHash) {
    return null;
  }

  const now = new Date();
  const session = await prisma.session.findUnique({
    where: { tokenHash },
    include: currentSessionInclude,
  });

  if (
    !session ||
    session.revokedAt ||
    session.expiresAt <= now ||
    session.user.status !== "ACTIVE"
  ) {
    return null;
  }

  if (
    now.getTime() - session.lastSeenAt.getTime() >=
    LAST_SEEN_UPDATE_INTERVAL_MS
  ) {
    await prisma.session.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
        lastSeenAt: {
          lt: new Date(now.getTime() - LAST_SEEN_UPDATE_INTERVAL_MS),
        },
      },
      data: { lastSeenAt: now },
    });
  }

  return session;
}

export async function findSessionByToken(token: unknown) {
  if (!isValidSessionToken(token)) {
    return null;
  }

  const tokenHash = hashSessionToken(token);

  if (!tokenHash) {
    return null;
  }

  return getPrismaClient().session.findUnique({
    where: { tokenHash },
    include: currentSessionInclude,
  });
}

export async function revokeSession(
  sessionId: string,
  client: SessionWriter = getPrismaClient(),
): Promise<boolean> {
  const result = await client.session.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return result.count > 0;
}

export async function revokeOtherSessions(
  userId: string,
  currentSessionId: string,
  client: SessionWriter = getPrismaClient(),
): Promise<number> {
  const result = await client.session.updateMany({
    where: {
      userId,
      id: { not: currentSessionId },
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return result.count;
}

export async function revokeAllSessions(
  userId: string,
  client: SessionWriter = getPrismaClient(),
): Promise<number> {
  const result = await client.session.updateMany({
    where: {
      userId,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });

  return result.count;
}

export async function rotateUserSessions(
  userId: string,
  context: RequestContext,
  client: SessionWriter = getPrismaClient(),
) {
  const revokedSessionCount = await revokeAllSessions(userId, client);
  const createdSession = await createSession(userId, context, client);

  return {
    ...createdSession,
    revokedSessionCount,
  };
}
