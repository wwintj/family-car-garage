import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { UserManagementError } from "./user-management-errors";
import type { AdminActorSnapshot } from "./user-management";

export function adminJson(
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

export async function requireAdminActorSnapshot(): Promise<AdminActorSnapshot> {
  try {
    const authenticated = await requireUser();

    if (authenticated.user.role !== "SUPER_ADMIN") {
      throw new UserManagementError("FORBIDDEN");
    }

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new UserManagementError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new UserManagementError("FORBIDDEN");
    }

    throw error;
  }
}

export function userManagementErrorResponse(
  error: unknown,
): NextResponse | null {
  if (!(error instanceof UserManagementError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return adminJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return adminJson({ message: "没有操作权限" }, 403);
    case "USER_NOT_FOUND":
      return adminJson({ message: "用户不存在" }, 404);
    case "USERNAME_EXISTS":
      return adminJson({ message: "用户名已存在" }, 409);
    case "SELF_PROTECTED":
      return adminJson({ message: "不能对当前账户执行此操作" }, 403);
    case "SUPER_ADMIN_PROTECTED":
      return adminJson({ message: "不能管理其他超级管理员" }, 403);
    case "NO_CHANGES":
      return adminJson(
        {
          message:
            error.noChangesKind === "status"
              ? "用户状态未发生变化"
              : "用户信息未发生变化",
        },
        200,
      );
  }
}
