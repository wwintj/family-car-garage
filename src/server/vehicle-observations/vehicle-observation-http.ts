import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { VehicleObservationError } from "./vehicle-observation-errors";
import type { VehicleObservationActorSnapshot } from "./vehicle-observation-management";

export function observationJson(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function requireObservationActorSnapshot(): Promise<VehicleObservationActorSnapshot> {
  try {
    const authenticated = await requireUser();

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
      role: authenticated.user.role,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new VehicleObservationError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new VehicleObservationError("FORBIDDEN");
    }

    throw error;
  }
}

export function observationErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof VehicleObservationError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return observationJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return observationJson({ message: "没有操作权限" }, 403);
    case "VEHICLE_NOT_FOUND":
    case "OBSERVATION_NOT_FOUND":
      return observationJson({ message: "车辆或读数记录不存在" }, 404);
    case "VEHICLE_ARCHIVED":
      return observationJson({ message: "归档车辆不能新增读数" }, 409);
    case "INCOMPATIBLE_FIELD":
      return observationJson(
        { message: "油量或电量与车辆动力类型不匹配" },
        400,
      );
    case "ODOMETER_ROLLBACK":
      return observationJson(
        {
          code: "ODOMETER_ROLLBACK",
          message: "里程与相邻读数不一致，请确认是仪表更换还是数据无误",
          rollback: error.rollback ?? null,
        },
        409,
      );
    case "NO_CHANGES":
      return observationJson({ message: "读数未发生变化" }, 400);
    case "VERSION_CONFLICT":
      return observationJson({ message: "读数已被更正，请刷新后重试" }, 409);
  }
}
