import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { EnergyRecordError } from "./energy-record-errors";
import type { EnergyActorSnapshot } from "./energy-record-management";

export function energyJson(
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

export async function requireEnergyActorSnapshot(): Promise<EnergyActorSnapshot> {
  try {
    const authenticated = await requireUser();

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
      role: authenticated.user.role,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new EnergyRecordError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new EnergyRecordError("FORBIDDEN");
    }

    throw error;
  }
}

export function energyRecordErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof EnergyRecordError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return energyJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return energyJson({ message: "没有操作权限" }, 403);
    case "VEHICLE_NOT_FOUND":
    case "RECORD_NOT_FOUND":
      return energyJson({ message: "车辆或能源记录不存在" }, 404);
    case "VEHICLE_ARCHIVED":
      return energyJson({ message: "归档车辆不能新增能源记录" }, 409);
    case "VERSION_CONFLICT":
      return energyJson({ message: "记录已被更正，请刷新后重试" }, 409);
    case "INCOMPATIBLE_TYPE":
      return energyJson({ message: "能源记录类型与车辆动力类型不兼容" }, 400);
    case "TYPE_MISMATCH":
      return energyJson({ message: "能源记录类型不能更改" }, 400);
    case "NO_CHANGES":
      return energyJson({ message: "请至少修改一项记录内容" }, 400);
    case "ESTIMATE_INVALID":
      return energyJson(
        {
          code: "ESTIMATE_INVALID",
          message: error.detail ?? "无法按电价估算费用",
        },
        400,
      );
  }
}
