import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import { createVehicle } from "@/server/vehicles/vehicle-management";
import {
  requireVehicleAdminActorSnapshot,
  vehicleJson,
  vehicleManagementErrorResponse,
} from "@/server/vehicles/vehicle-management-http";
import { createVehicleSchema } from "@/server/vehicles/vehicle-management-validation";

export async function POST(request: NextRequest) {
  if (!isTrustedRequestOrigin(request)) {
    return vehicleJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireVehicleAdminActorSnapshot();
  } catch (error) {
    return (
      vehicleManagementErrorResponse(error) ??
      vehicleJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return vehicleJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createVehicleSchema.safeParse(rawBody);

  if (!parsed.success) {
    return vehicleJson(
      { message: parsed.error.issues[0]?.message ?? "车辆信息不符合要求" },
      400,
    );
  }

  try {
    const vehicle = await createVehicle(
      {
        ...actor,
        ...getRequestContext(request),
      },
      parsed.data,
    );

    return vehicleJson(
      {
        message: "车辆创建成功",
        vehicleId: vehicle.id,
      },
      201,
    );
  } catch (error) {
    const knownResponse = vehicleManagementErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create vehicle request failed");
    return vehicleJson({ message: "车辆创建暂时不可用，请稍后重试" }, 503);
  }
}
