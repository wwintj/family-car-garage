import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  requireServiceItemActorSnapshot,
  serviceItemErrorResponse,
  serviceItemJson,
} from "@/server/service-items/service-item-http";
import { correctServiceItem } from "@/server/service-items/service-item-management";
import {
  correctServiceItemSchema,
  serviceItemIdSchema,
  serviceItemRecordIdSchema,
  serviceItemVehicleIdSchema,
} from "@/server/service-items/service-item-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; recordId: string; itemId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return serviceItemJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireServiceItemActorSnapshot();

    if (actor.role !== "SUPER_ADMIN") {
      return serviceItemJson({ message: "没有操作权限" }, 403);
    }
  } catch (error) {
    return (
      serviceItemErrorResponse(error) ??
      serviceItemJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const params = await context.params;
  const vehicleId = serviceItemVehicleIdSchema.safeParse(params.vehicleId);
  const recordId = serviceItemRecordIdSchema.safeParse(params.recordId);
  const itemId = serviceItemIdSchema.safeParse(params.itemId);

  if (!vehicleId.success || !recordId.success || !itemId.success) {
    return serviceItemJson({ message: "零件或耗材明细不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return serviceItemJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = correctServiceItemSchema.safeParse(body);

  if (!parsed.success) {
    return serviceItemJson(
      { message: parsed.error.issues[0]?.message ?? "更正内容不符合要求" },
      400,
    );
  }

  try {
    const result = await correctServiceItem(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      recordId.data,
      itemId.data,
      parsed.data,
    );

    return serviceItemJson(
      { message: "零件或耗材明细已更正", versionNumber: result.versionNumber },
      200,
    );
  } catch (error) {
    const knownResponse = serviceItemErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Correct service item request failed");
    return serviceItemJson(
      { message: "零件或耗材明细更正暂时不可用，请稍后重试" },
      503,
    );
  }
}
