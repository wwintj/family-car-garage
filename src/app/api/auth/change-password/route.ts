import { NextResponse, type NextRequest } from "next/server";

import { AuditAction } from "@/generated/prisma/client";
import { DEFAULT_AUTHENTICATED_PATH } from "@/lib/auth-navigation";
import { appendAuditLog } from "@/server/auth/audit";
import {
  AuthenticationError,
  requireAuthenticatedUser,
} from "@/server/auth/current-user";
import {
  hashPassword,
  isPasswordReused,
  verifyPassword,
} from "@/server/auth/password";
import { isPasswordChangeTransactionAuthenticated } from "@/server/auth/password-change-auth";
import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  getSessionCookieOptions,
  rotateUserSessions,
} from "@/server/auth/session";
import { SESSION_COOKIE_NAME } from "@/server/auth/constants";
import { changePasswordRequestSchema } from "@/server/auth/validation";
import { getPrismaClient } from "@/server/db/prisma";
import { lockSessionRow, lockUserRow } from "@/server/db/row-locks";

class PasswordChangeRejectedError extends Error {
  constructor(readonly reason: "CURRENT_PASSWORD_INVALID" | "PASSWORD_REUSED") {
    super("Password change rejected");
  }
}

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

export async function POST(request: NextRequest) {
  if (!isTrustedRequestOrigin(request)) {
    return jsonResponse({ message: "请求来源无效" }, 403);
  }

  let authenticated;

  try {
    authenticated = await requireAuthenticatedUser();
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return jsonResponse({ message: "登录状态已失效，请重新登录" }, 401);
    }

    console.error("Failed to read the current session");
    return jsonResponse({ message: "认证服务暂时不可用，请稍后重试" }, 503);
  }
  const { session } = authenticated;

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return jsonResponse({ message: "请求格式不正确" }, 400);
  }

  const parsed = changePasswordRequestSchema.safeParse(rawBody);

  if (!parsed.success) {
    return jsonResponse(
      { message: parsed.error.issues[0]?.message ?? "密码输入不符合要求" },
      400,
    );
  }

  const context = getRequestContext(request);
  const { currentPassword, newPassword } = parsed.data;

  try {
    const prisma = getPrismaClient();
    const newPasswordHash = await hashPassword(newPassword);
    const rotated = await prisma.$transaction(async (transaction) => {
      await lockUserRow(transaction, session.user.id);
      await lockSessionRow(transaction, session.id);
      const user = await transaction.user.findUnique({
        where: { id: session.user.id },
        select: {
          id: true,
          status: true,
          passwordHash: true,
        },
      });
      const currentSession = await transaction.session.findUnique({
        where: { id: session.id },
        select: {
          userId: true,
          revokedAt: true,
          expiresAt: true,
        },
      });
      const now = new Date();

      if (
        !user ||
        !currentSession ||
        !isPasswordChangeTransactionAuthenticated(
          session.user.id,
          user,
          currentSession,
          now,
        )
      ) {
        throw new AuthenticationError();
      }

      if (!(await verifyPassword(currentPassword, user.passwordHash))) {
        throw new PasswordChangeRejectedError("CURRENT_PASSWORD_INVALID");
      }

      if (await isPasswordReused(newPassword, user.passwordHash)) {
        throw new PasswordChangeRejectedError("PASSWORD_REUSED");
      }

      await transaction.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newPasswordHash,
          passwordChangedAt: new Date(),
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      const newSession = await rotateUserSessions(
        user.id,
        context,
        transaction,
      );
      await appendAuditLog(
        {
          actorUserId: user.id,
          action: AuditAction.PASSWORD_CHANGED,
          targetType: "User",
          targetId: user.id,
          ipAddress: context.ipAddress,
        },
        transaction,
      );

      if (newSession.revokedSessionCount > 0) {
        await appendAuditLog(
          {
            actorUserId: user.id,
            action: AuditAction.SESSION_REVOKED,
            targetType: "UserSessions",
            targetId: user.id,
            metadata: {
              revokedCount: newSession.revokedSessionCount,
            },
            ipAddress: context.ipAddress,
          },
          transaction,
        );
      }

      return {
        ...newSession,
      };
    });

    const response = jsonResponse(
      {
        message: "密码修改成功",
        redirectTo: DEFAULT_AUTHENTICATED_PATH,
        revokedSessionCount: rotated.revokedSessionCount,
      },
      200,
    );

    try {
      response.cookies.set(
        SESSION_COOKIE_NAME,
        rotated.token,
        getSessionCookieOptions(rotated.session.expiresAt),
      );
      return response;
    } catch {
      const errorResponse = jsonResponse(
        { message: "密码已修改，请重新登录" },
        503,
      );
      errorResponse.cookies.set(
        SESSION_COOKIE_NAME,
        "",
        getSessionCookieOptions(new Date(0)),
      );
      return errorResponse;
    }
  } catch (error) {
    if (error instanceof AuthenticationError) {
      return jsonResponse({ message: "登录状态已失效，请重新登录" }, 401);
    }

    if (error instanceof PasswordChangeRejectedError) {
      return jsonResponse(
        {
          message:
            error.reason === "PASSWORD_REUSED"
              ? "新密码不能与当前密码相同"
              : "当前密码不正确",
        },
        400,
      );
    }

    console.error("Password change request failed");
    return jsonResponse({ message: "密码修改暂时不可用，请稍后重试" }, 503);
  }
}
