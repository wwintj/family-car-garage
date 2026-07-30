import "server-only";

import { NextResponse } from "next/server";

import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

import { VehicleManagementError } from "./vehicle-management-errors";
import type { VehicleActorSnapshot } from "./vehicle-management";

export function vehicleJson(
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

export async function requireVehicleAdminActorSnapshot(): Promise<VehicleActorSnapshot> {
  try {
    const authenticated = await requireUser();

    if (authenticated.user.role !== "SUPER_ADMIN") {
      throw new VehicleManagementError("FORBIDDEN");
    }

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new VehicleManagementError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new VehicleManagementError("FORBIDDEN");
    }

    throw error;
  }
}

export function vehicleManagementErrorResponse(
  error: unknown,
): NextResponse | null {
  if (!(error instanceof VehicleManagementError)) {
    return null;
  }

  switch (error.code) {
    case "UNAUTHENTICATED":
      return vehicleJson({ message: "登录状态已失效，请重新登录" }, 401);
    case "FORBIDDEN":
      return vehicleJson({ message: "没有操作权限" }, 403);
    case "VEHICLE_NOT_FOUND":
      return vehicleJson({ message: "车辆不存在" }, 404);
    case "VEHICLE_IDENTIFIER_EXISTS":
      return vehicleJson({ message: "车牌或 VIN 已被其他车辆使用" }, 409);
    case "INVALID_ACCESS":
      return vehicleJson({ message: "授权用户信息不符合要求" }, 400);
    case "NO_CHANGES":
      return vehicleJson(
        {
          message:
            error.noChangesKind === "status"
              ? "车辆状态未发生变化"
              : error.noChangesKind === "access"
                ? "车辆授权未发生变化"
                : "车辆资料未发生变化",
        },
        200,
      );
  }
}
