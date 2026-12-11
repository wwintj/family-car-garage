import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import { VehicleObservationError } from "@/server/vehicle-observations/vehicle-observation-errors";
import {
  observationErrorResponse,
  observationJson,
  requireObservationActorSnapshot,
} from "@/server/vehicle-observations/vehicle-observation-http";
import { patchVehicleObservation } from "@/server/vehicle-observations/vehicle-observation-management";
import {
  observationIdSchema,
  patchVehicleObservationSchema,
} from "@/server/vehicle-observations/vehicle-observation-validation";
import { vehicleIdSchema } from "@/server/vehicles/vehicle-management-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
    observationId: string;
  }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return observationJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireObservationActorSnapshot();

    if (actor.role !== "SUPER_ADMIN") {
      throw new VehicleObservationError("FORBIDDEN");
    }
  } catch (error) {
    return (
      observationErrorResponse(error) ??
      observationJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const params = await context.params;
  const vehicleId = vehicleIdSchema.safeParse(params.vehicleId);
  const observationId = observationIdSchema.safeParse(params.observationId);

  if (!vehicleId.success || !observationId.success) {
    return observationJson({ message: "车辆或读数记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return observationJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = patchVehicleObservationSchema.safeParse(body);

  if (!parsed.success) {
    return observationJson(
      { message: parsed.error.issues[0]?.message ?? "读数不符合要求" },
      400,
    );
  }

  try {
    const result = await patchVehicleObservation(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      observationId.data,
      parsed.data,
    );

    return observationJson(
      {
        message: result.voided ? "读数已作废" : "读数已更正",
        versionNumber: result.versionNumber,
      },
      200,
    );
  } catch (error) {
    const knownResponse = observationErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Patch vehicle observation request failed");
    return observationJson({ message: "读数暂时无法更正，请稍后重试" }, 503);
  }
}
