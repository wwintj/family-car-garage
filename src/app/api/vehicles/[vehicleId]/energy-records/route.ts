import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  energyJson,
  energyRecordErrorResponse,
  requireEnergyActorSnapshot,
} from "@/server/energy-records/energy-record-http";
import { createEnergyRecord } from "@/server/energy-records/energy-record-management";
import {
  createEnergyRecordSchema,
  energyVehicleIdSchema,
} from "@/server/energy-records/energy-record-validation";

type RouteContext = {
  params: Promise<{
    vehicleId: string;
  }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return energyJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireEnergyActorSnapshot();
  } catch (error) {
    return (
      energyRecordErrorResponse(error) ??
      energyJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const vehicleId = energyVehicleIdSchema.safeParse(
    (await context.params).vehicleId,
  );

  if (!vehicleId.success) {
    return energyJson({ message: "车辆或能源记录不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return energyJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createEnergyRecordSchema.safeParse(body);

  if (!parsed.success) {
    return energyJson(
      {
        message: parsed.error.issues[0]?.message ?? "能源记录不符合要求",
      },
      400,
    );
  }

  try {
    const record = await createEnergyRecord(
      {
        ...actor,
        ...getRequestContext(request),
      },
      vehicleId.data,
      parsed.data,
    );

    return energyJson(
      {
        message:
          parsed.data.type === "FUEL" ? "加油记录已添加" : "充电记录已添加",
        recordId: record.id,
      },
      201,
    );
  } catch (error) {
    const knownResponse = energyRecordErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create energy record request failed");
    return energyJson({ message: "能源记录创建暂时不可用，请稍后重试" }, 503);
  }
}
