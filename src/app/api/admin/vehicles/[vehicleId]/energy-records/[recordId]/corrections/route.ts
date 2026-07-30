import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  energyJson,
  energyRecordErrorResponse,
  requireEnergyActorSnapshot,
} from "@/server/energy-records/energy-record-http";
import { correctEnergyRecord } from "@/server/energy-records/energy-record-management";
import {
  correctEnergyRecordSchema,
  energyRecordIdSchema,
  energyVehicleIdSchema,
} from "@/server/energy-records/energy-record-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
    recordId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return energyJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireEnergyActorSnapshot();

    if (actor.role !== "SUPER_ADMIN") {
      return energyJson({ message: "没有操作权限" }, 403);
    }
  } catch (error) {
    return (
      energyRecordErrorResponse(error) ??
      energyJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const params = await context.params;
  const vehicleId = energyVehicleIdSchema.safeParse(params.vehicleId);
  const recordId = energyRecordIdSchema.safeParse(params.recordId);

  if (!vehicleId.success || !recordId.success) {
    return energyJson({ message: "车辆或能源记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return energyJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = correctEnergyRecordSchema.safeParse(body);

  if (!parsed.success) {
    return energyJson(
      {
        message: parsed.error.issues[0]?.message ?? "更正内容不符合要求",
      },
      400,
    );
  }

  try {
    const result = await correctEnergyRecord(
      {
        ...actor,
        ...getRequestContext(request),
      },
      vehicleId.data,
      recordId.data,
      parsed.data,
    );

    return energyJson(
      {
        message: "能源记录已更正",
        versionNumber: result.versionNumber,
      },
      200,
    );
  } catch (error) {
    const knownResponse = energyRecordErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Correct energy record request failed");
    return energyJson({ message: "能源记录更正暂时不可用，请稍后重试" }, 503);
  }
}
