import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  requireVehicleSpecActorSnapshot,
  vehicleSpecErrorResponse,
  vehicleSpecJson,
} from "@/server/vehicle-specs/vehicle-spec-http";
import {
  removeVehicleSpecification,
  setVehicleSpecification,
} from "@/server/vehicle-specs/vehicle-spec-management";
import { vehicleSpecMutationSchema } from "@/server/vehicle-specs/vehicle-spec-validation";
import { vehicleIdSchema } from "@/server/vehicles/vehicle-management-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return vehicleSpecJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireVehicleSpecActorSnapshot();
  } catch (error) {
    return (
      vehicleSpecErrorResponse(error) ??
      vehicleSpecJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const vehicleId = vehicleIdSchema.safeParse((await context.params).vehicleId);

  if (!vehicleId.success) {
    return vehicleSpecJson({ message: "车辆或参数不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return vehicleSpecJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = vehicleSpecMutationSchema.safeParse(body);

  if (!parsed.success) {
    return vehicleSpecJson(
      { message: parsed.error.issues[0]?.message ?? "参数不符合要求" },
      400,
    );
  }

  const mutationContext = { ...actor, ...getRequestContext(request) };

  try {
    if (parsed.data.action === "set") {
      const result = await setVehicleSpecification(
        mutationContext,
        vehicleId.data,
        parsed.data,
      );

      return vehicleSpecJson(
        {
          message: "参数已保存",
          key: result.key,
          versionNumber: result.versionNumber,
        },
        result.versionNumber === 1 ? 201 : 200,
      );
    }

    const result = await removeVehicleSpecification(
      mutationContext,
      vehicleId.data,
      parsed.data,
    );

    return vehicleSpecJson(
      { message: "参数已删除", versionNumber: result.versionNumber },
      200,
    );
  } catch (error) {
    const knownResponse = vehicleSpecErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Vehicle specification request failed");
    return vehicleSpecJson(
      { message: "技术档案暂时无法保存，请稍后重试" },
      503,
    );
  }
}
