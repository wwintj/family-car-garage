import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  requireServiceActorSnapshot,
  serviceJson,
  serviceRecordErrorResponse,
} from "@/server/service-records/service-record-http";
import { correctServiceRecord } from "@/server/service-records/service-record-management";
import {
  correctServiceRecordSchema,
  serviceRecordIdSchema,
  serviceVehicleIdSchema,
} from "@/server/service-records/service-record-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; recordId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return serviceJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireServiceActorSnapshot();

    if (actor.role !== "SUPER_ADMIN") {
      return serviceJson({ message: "没有操作权限" }, 403);
    }
  } catch (error) {
    return (
      serviceRecordErrorResponse(error) ??
      serviceJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const params = await context.params;
  const vehicleId = serviceVehicleIdSchema.safeParse(params.vehicleId);
  const recordId = serviceRecordIdSchema.safeParse(params.recordId);

  if (!vehicleId.success || !recordId.success) {
    return serviceJson({ message: "车辆或维修保养记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return serviceJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = correctServiceRecordSchema.safeParse(body);

  if (!parsed.success) {
    return serviceJson(
      { message: parsed.error.issues[0]?.message ?? "更正内容不符合要求" },
      400,
    );
  }

  try {
    const result = await correctServiceRecord(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      recordId.data,
      parsed.data,
    );

    return serviceJson(
      { message: "维修保养记录已更正", versionNumber: result.versionNumber },
      200,
    );
  } catch (error) {
    const knownResponse = serviceRecordErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Correct service record request failed");
    return serviceJson(
      { message: "维修保养记录更正暂时不可用，请稍后重试" },
      503,
    );
  }
}
