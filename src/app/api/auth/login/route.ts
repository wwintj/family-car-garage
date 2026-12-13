import { NextResponse, type NextRequest } from "next/server";

import { AuditAction, LoginFailureReason } from "@/generated/prisma/client";
import {
  LOGIN_FAILURE_RESPONSE,
  LOGIN_FAILURE_STATUS,
} from "@/lib/auth-messages";
import { appendAuditLog } from "@/server/auth/audit";
import { getAuthenticatedRedirect } from "@/server/auth/authenticated-redirect";
import { DUMMY_PASSWORD_HASH, verifyPassword } from "@/server/auth/password";
import {
  ipFailureWindowStart,
  ipIsThrottled,
  resetLoginState,
  transitionLoginFailure,
} from "@/server/auth/login-state";
import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import { createSession, getSessionCookieOptions } from "@/server/auth/session";
import {
  loginRequestSchema,
  normalizeUsername,
} from "@/server/auth/validation";
import { getPrismaClient } from "@/server/db/prisma";
import { lockUserRow } from "@/server/db/row-locks";
import { getServerEnv } from "@/lib/env";

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

function loginFailureResponse(): NextResponse {
  return jsonResponse(LOGIN_FAILURE_RESPONSE, LOGIN_FAILURE_STATUS);
}

function safeAttemptUsername(value: unknown): string {
  if (typeof value !== "string") {
    return "invalid";
  }

  const normalized = normalizeUsername(value);
  return /^[a-z0-9._-]{3,32}$/.test(normalized) ? normalized : "invalid";
}

export async function POST(request: NextRequest) {
  if (!isTrustedRequestOrigin(request)) {
    return jsonResponse({ message: "请求来源无效" }, 403);
  }

  const context = getRequestContext(request);

  // M13: refuse an IP that keeps failing, before any password is checked.
  if (context.ipAddress) {
    try {
      const recentFailures = await getPrismaClient().loginAttempt.count({
        where: {
          ipAddress: context.ipAddress,
          success: false,
          createdAt: { gte: ipFailureWindowStart(new Date()) },
        },
      });
      if (ipIsThrottled(recentFailures)) {
        return jsonResponse(
          { message: "登录尝试次数过多，请 15 分钟后再试" },
          429,
        );
      }
    } catch {
      console.error("Login throttle check failed");
    }
  }

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return loginFailureResponse();
  }

  let callbackUrl: unknown;
  let loginBody = rawBody;

  if (
    typeof rawBody === "object" &&
    rawBody !== null &&
    !Array.isArray(rawBody) &&
    "callbackUrl" in rawBody
  ) {
    const { callbackUrl: requestedCallbackUrl, ...credentials } =
      rawBody as Record<string, unknown>;
    callbackUrl = requestedCallbackUrl;
    loginBody = credentials;
  }

  const parsed = loginRequestSchema.safeParse(loginBody);

  if (!parsed.success) {
    const username =
      typeof rawBody === "object" && rawBody !== null && "username" in rawBody
        ? safeAttemptUsername(rawBody.username)
        : "invalid";

    try {
      const prisma = getPrismaClient();
      await prisma.$transaction(async (transaction) => {
        await transaction.loginAttempt.create({
          data: {
            username,
            success: false,
            failureReason: LoginFailureReason.INVALID_CREDENTIALS,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await appendAuditLog(
          {
            action: AuditAction.LOGIN_FAILED,
            targetType: "User",
            metadata: { reason: LoginFailureReason.INVALID_CREDENTIALS },
            ipAddress: context.ipAddress,
          },
          transaction,
        );
      });
    } catch {
      console.error("Failed to persist an invalid login attempt");
    }

    return loginFailureResponse();
  }

  const { username, password } = parsed.data;

  try {
    const prisma = getPrismaClient();
    const candidateUser = await prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });

    if (!candidateUser) {
      await verifyPassword(password, DUMMY_PASSWORD_HASH);
      await prisma.$transaction(async (transaction) => {
        await transaction.loginAttempt.create({
          data: {
            username,
            success: false,
            failureReason: LoginFailureReason.INVALID_CREDENTIALS,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await appendAuditLog(
          {
            action: AuditAction.LOGIN_FAILED,
            targetType: "User",
            metadata: { reason: LoginFailureReason.INVALID_CREDENTIALS },
            ipAddress: context.ipAddress,
          },
          transaction,
        );
      });

      return loginFailureResponse();
    }

    const result = await prisma.$transaction(async (transaction) => {
      await lockUserRow(transaction, candidateUser.id);
      const user = await transaction.user.findUnique({
        where: { id: candidateUser.id },
      });
      const now = new Date();

      if (!user) {
        await verifyPassword(password, DUMMY_PASSWORD_HASH);
        await transaction.loginAttempt.create({
          data: {
            username,
            success: false,
            failureReason: LoginFailureReason.INVALID_CREDENTIALS,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await appendAuditLog(
          {
            action: AuditAction.LOGIN_FAILED,
            targetType: "User",
            metadata: { reason: LoginFailureReason.INVALID_CREDENTIALS },
            ipAddress: context.ipAddress,
          },
          transaction,
        );

        return {
          kind: "failure" as const,
        };
      }

      const passwordMatches = await verifyPassword(password, user.passwordHash);
      const accountIsLocked =
        user.lockedUntil !== null && user.lockedUntil > now;

      if (accountIsLocked || user.status === "DISABLED") {
        const failureReason =
          user.status === "DISABLED"
            ? LoginFailureReason.ACCOUNT_DISABLED
            : LoginFailureReason.ACCOUNT_LOCKED;

        await transaction.loginAttempt.create({
          data: {
            userId: user.id,
            username,
            success: false,
            failureReason,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await appendAuditLog(
          {
            action: AuditAction.LOGIN_FAILED,
            targetType: "User",
            targetId: user.id,
            metadata: { reason: failureReason },
            ipAddress: context.ipAddress,
          },
          transaction,
        );

        return {
          kind: "failure" as const,
        };
      }

      if (!passwordMatches) {
        const failure = transitionLoginFailure(user, now);
        await transaction.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: failure.failedLoginCount,
            lockedUntil: failure.lockedUntil,
          },
        });
        await transaction.loginAttempt.create({
          data: {
            userId: user.id,
            username,
            success: false,
            failureReason: LoginFailureReason.INVALID_CREDENTIALS,
            ipAddress: context.ipAddress,
            userAgent: context.userAgent,
          },
        });
        await appendAuditLog(
          {
            action: AuditAction.LOGIN_FAILED,
            targetType: "User",
            targetId: user.id,
            metadata: {
              reason: LoginFailureReason.INVALID_CREDENTIALS,
              locked: failure.locked,
            },
            ipAddress: context.ipAddress,
          },
          transaction,
        );

        return {
          kind: "failure" as const,
        };
      }

      await transaction.user.update({
        where: { id: user.id },
        data: {
          ...resetLoginState(),
          lastLoginAt: now,
        },
      });
      const createdSession = await createSession(user.id, context, transaction);
      await transaction.loginAttempt.create({
        data: {
          userId: user.id,
          username,
          success: true,
          ipAddress: context.ipAddress,
          userAgent: context.userAgent,
        },
      });
      await appendAuditLog(
        {
          actorUserId: user.id,
          action: AuditAction.LOGIN_SUCCESS,
          targetType: "User",
          targetId: user.id,
          ipAddress: context.ipAddress,
        },
        transaction,
      );

      return {
        kind: "success" as const,
        ...createdSession,
        mustChangePassword: user.mustChangePassword,
      };
    });

    if (result.kind === "failure") {
      return loginFailureResponse();
    }

    const redirectTo = getAuthenticatedRedirect({
      callbackUrl,
      mustChangePassword: result.mustChangePassword,
    });
    const response = jsonResponse({ redirectTo }, 200);
    const env = getServerEnv();
    response.cookies.set(
      env.SESSION_COOKIE_NAME,
      result.token,
      getSessionCookieOptions(result.session.expiresAt),
    );

    return response;
  } catch {
    console.error("Login request failed");
    return jsonResponse({ message: "登录暂时不可用，请稍后重试" }, 503);
  }
}
