import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  requireServiceActorSnapshot,
  serviceJson,
  serviceRecordErrorResponse,
} from "@/server/service-records/service-record-http";
import { createServiceRecord } from "@/server/service-records/service-record-management";
import {
  createServiceRecordSchema,
  serviceVehicleIdSchema,
} from "@/server/service-records/service-record-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return serviceJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireServiceActorSnapshot();
  } catch (error) {
    return (
      serviceRecordErrorResponse(error) ??
      serviceJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const vehicleId = serviceVehicleIdSchema.safeParse(
    (await context.params).vehicleId,
  );

  if (!vehicleId.success) {
    return serviceJson({ message: "车辆或维修保养记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return serviceJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createServiceRecordSchema.safeParse(body);

  if (!parsed.success) {
    return serviceJson(
      {
        message: parsed.error.issues[0]?.message ?? "维修保养记录不符合要求",
      },
      400,
    );
  }

  try {
    const record = await createServiceRecord(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      parsed.data,
    );

    return serviceJson(
      {
        message:
          parsed.data.type === "MAINTENANCE"
            ? "保养记录已添加"
            : "维修记录已添加",
        recordId: record.id,
      },
      201,
    );
  } catch (error) {
    const knownResponse = serviceRecordErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create service record request failed");
    return serviceJson(
      { message: "维修保养记录创建暂时不可用，请稍后重试" },
      503,
    );
  }
}
