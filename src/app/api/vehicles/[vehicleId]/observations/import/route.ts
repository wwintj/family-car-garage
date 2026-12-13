import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  observationErrorResponse,
  observationJson,
  requireObservationActorSnapshot,
} from "@/server/vehicle-observations/vehicle-observation-http";
import { importVehicleObservations } from "@/server/vehicle-observations/vehicle-observation-management";
import { importVehicleObservationsSchema } from "@/server/vehicle-observations/vehicle-observation-validation";
import { vehicleIdSchema } from "@/server/vehicles/vehicle-management-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
  }>;
};

/** M14: imports readings parsed in the browser from an OBD app's CSV log. */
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

  const parsed = importVehicleObservationsSchema.safeParse(body);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const row =
      issue && issue.path[0] === "readings" && typeof issue.path[1] === "number"
        ? `第 ${issue.path[1] + 1} 条：`
        : "";
    return observationJson(
      { message: `${row}${issue?.message ?? "读数不符合要求"}` },
      400,
    );
  }

  try {
    const result = await importVehicleObservations(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      parsed.data.readings,
    );

    return observationJson({ message: "导入完成", ...result }, 200);
  } catch (error) {
    const knownResponse = observationErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Import vehicle observations request failed");
    return observationJson({ message: "读数暂时无法导入，请稍后重试" }, 503);
  }
}
