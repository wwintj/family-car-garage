import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { ServiceItemError } from "./service-item-errors";
import type { ServiceItemActorSnapshot } from "./service-item-management";

export function serviceItemJson(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function requireServiceItemActorSnapshot(): Promise<ServiceItemActorSnapshot> {
  try {
    const authenticated = await requireUser();

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
      role: authenticated.user.role,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new ServiceItemError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new ServiceItemError("FORBIDDEN");
    }

    throw error;
  }
}

export function serviceItemErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof ServiceItemError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return serviceItemJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return serviceItemJson({ message: "没有操作权限" }, 403);
    case "RESOURCE_NOT_FOUND":
      return serviceItemJson({ message: "零件或耗材明细不存在" }, 404);
    case "VEHICLE_ARCHIVED":
      return serviceItemJson(
        { message: "归档车辆不能新增零件或耗材明细" },
        409,
      );
    case "VERSION_CONFLICT":
      return serviceItemJson({ message: "明细已被更正，请刷新后重试" }, 409);
    case "NO_CHANGES":
      return serviceItemJson({ message: "请至少修改一项零件或耗材内容" }, 400);
  }
}
