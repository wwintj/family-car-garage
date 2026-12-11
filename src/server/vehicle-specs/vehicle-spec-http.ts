import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { VehicleSpecError } from "./vehicle-spec-errors";
import type { VehicleSpecActorSnapshot } from "./vehicle-spec-management";

export function vehicleSpecJson(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function requireVehicleSpecActorSnapshot(): Promise<VehicleSpecActorSnapshot> {
  try {
    const authenticated = await requireUser();

    if (authenticated.user.role !== "SUPER_ADMIN") {
      throw new VehicleSpecError("FORBIDDEN");
    }

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new VehicleSpecError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new VehicleSpecError("FORBIDDEN");
    }

    throw error;
  }
}

export function vehicleSpecErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof VehicleSpecError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return vehicleSpecJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return vehicleSpecJson({ message: "没有操作权限" }, 403);
    case "VEHICLE_NOT_FOUND":
    case "SPEC_NOT_FOUND":
      return vehicleSpecJson({ message: "车辆或参数不存在" }, 404);
    case "VEHICLE_ARCHIVED":
      return vehicleSpecJson({ message: "归档车辆的技术档案只读" }, 409);
    case "SPEC_NOT_APPLICABLE":
      return vehicleSpecJson(
        { message: "该参数不适用于这辆车的动力类型" },
        400,
      );
    case "TOO_MANY_SPECS":
      return vehicleSpecJson({ message: "参数数量已达上限" }, 409);
    case "NO_CHANGES":
      return vehicleSpecJson({ message: "参数未发生变化" }, 400);
    case "VERSION_CONFLICT":
      return vehicleSpecJson({ message: "参数已被修改，请刷新后重试" }, 409);
  }
}
