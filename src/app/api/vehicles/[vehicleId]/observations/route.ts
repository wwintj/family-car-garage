import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  observationErrorResponse,
  observationJson,
  requireObservationActorSnapshot,
} from "@/server/vehicle-observations/vehicle-observation-http";
import { createVehicleObservation } from "@/server/vehicle-observations/vehicle-observation-management";
import { createVehicleObservationSchema } from "@/server/vehicle-observations/vehicle-observation-validation";
import { vehicleIdSchema } from "@/server/vehicles/vehicle-management-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return observationJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireObservationActorSnapshot();
  } catch (error) {
    return (
      observationErrorResponse(error) ??
      observationJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const vehicleId = vehicleIdSchema.safeParse((await context.params).vehicleId);

  if (!vehicleId.success) {
    return observationJson({ message: "车辆或读数记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return observationJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createVehicleObservationSchema.safeParse(body);

  if (!parsed.success) {
    return observationJson(
      { message: parsed.error.issues[0]?.message ?? "读数不符合要求" },
      400,
    );
  }

  try {
    const observation = await createVehicleObservation(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      parsed.data,
    );

    return observationJson(
      { message: "读数已记录", observationId: observation.id },
      201,
    );
  } catch (error) {
    const knownResponse = observationErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create vehicle observation request failed");
    return observationJson({ message: "读数暂时无法保存，请稍后重试" }, 503);
  }
}
