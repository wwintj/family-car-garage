import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { ServiceRecordError } from "./service-record-errors";
import type { ServiceActorSnapshot } from "./service-record-management";

export function serviceJson(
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

export async function requireServiceActorSnapshot(): Promise<ServiceActorSnapshot> {
  try {
    const authenticated = await requireUser();

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
      role: authenticated.user.role,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new ServiceRecordError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new ServiceRecordError("FORBIDDEN");
    }

    throw error;
  }
}

export function serviceRecordErrorResponse(
  error: unknown,
): NextResponse | null {
  if (!(error instanceof ServiceRecordError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return serviceJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return serviceJson({ message: "没有操作权限" }, 403);
    case "VEHICLE_NOT_FOUND":
    case "RECORD_NOT_FOUND":
      return serviceJson({ message: "车辆或维修保养记录不存在" }, 404);
    case "VEHICLE_ARCHIVED":
      return serviceJson({ message: "归档车辆不能新增维修保养记录" }, 409);
    case "VERSION_CONFLICT":
      return serviceJson({ message: "记录已被更正，请刷新后重试" }, 409);
    case "NO_CHANGES":
      return serviceJson({ message: "请至少修改一项记录内容" }, 400);
  }
}
