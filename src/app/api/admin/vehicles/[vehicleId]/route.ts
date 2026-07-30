import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  setVehicleAccess,
  setVehicleStatus,
  updateVehicleProfile,
} from "@/server/vehicles/vehicle-management";
import {
  requireVehicleAdminActorSnapshot,
  vehicleJson,
  vehicleManagementErrorResponse,
} from "@/server/vehicles/vehicle-management-http";
import {
  patchVehicleSchema,
  vehicleIdSchema,
} from "@/server/vehicles/vehicle-management-validation";

type VehicleRouteContext = {
  params: Promise<{
    vehicleId: string;
  }>;
};

export async function PATCH(
  request: NextRequest,
  context: VehicleRouteContext,
) {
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

  const vehicleId = vehicleIdSchema.safeParse((await context.params).vehicleId);

  if (!vehicleId.success) {
    return vehicleJson({ message: "车辆不存在" }, 404);
  }

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return vehicleJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = patchVehicleSchema.safeParse(rawBody);

  if (!parsed.success) {
    return vehicleJson(
      { message: parsed.error.issues[0]?.message ?? "车辆信息不符合要求" },
      400,
    );
  }

  try {
    const mutationActor = {
      ...actor,
      ...getRequestContext(request),
    };

    if (parsed.data.action === "update-profile") {
      await updateVehicleProfile(mutationActor, vehicleId.data, parsed.data);
      return vehicleJson({ message: "车辆资料已更新" }, 200);
    }

    if (parsed.data.action === "set-status") {
      const result = await setVehicleStatus(
        mutationActor,
        vehicleId.data,
        parsed.data,
      );
      return vehicleJson(
        {
          message: result.status === "ARCHIVED" ? "车辆已归档" : "车辆已恢复",
        },
        200,
      );
    }

    if (parsed.data.action === "set-access") {
      await setVehicleAccess(mutationActor, vehicleId.data, parsed.data);
      return vehicleJson({ message: "车辆授权已更新" }, 200);
    }

    return vehicleJson({ message: "车辆信息不符合要求" }, 400);
  } catch (error) {
    const knownResponse = vehicleManagementErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Update vehicle request failed");
    return vehicleJson({ message: "车辆操作暂时不可用，请稍后重试" }, 503);
  }
}
