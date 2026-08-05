import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  requireServiceItemActorSnapshot,
  serviceItemErrorResponse,
  serviceItemJson,
} from "@/server/service-items/service-item-http";
import { createServiceItem } from "@/server/service-items/service-item-management";
import {
  createServiceItemSchema,
  serviceItemRecordIdSchema,
  serviceItemVehicleIdSchema,
} from "@/server/service-items/service-item-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; recordId: string }>;
};

export async function POST(request: NextRequest, context: RouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return serviceItemJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireServiceItemActorSnapshot();
  } catch (error) {
    return (
      serviceItemErrorResponse(error) ??
      serviceItemJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const params = await context.params;
  const vehicleId = serviceItemVehicleIdSchema.safeParse(params.vehicleId);
  const recordId = serviceItemRecordIdSchema.safeParse(params.recordId);

  if (!vehicleId.success || !recordId.success) {
    return serviceItemJson({ message: "零件或耗材明细不存在" }, 404);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return serviceItemJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createServiceItemSchema.safeParse(body);

  if (!parsed.success) {
    return serviceItemJson(
      {
        message: parsed.error.issues[0]?.message ?? "明细内容不符合要求",
      },
      400,
    );
  }

  try {
    const item = await createServiceItem(
      { ...actor, ...getRequestContext(request) },
      vehicleId.data,
      recordId.data,
      parsed.data,
    );

    return serviceItemJson(
      { message: "零件或耗材明细已添加", itemId: item.id },
      201,
    );
  } catch (error) {
    const knownResponse = serviceItemErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create service item request failed");
    return serviceItemJson(
      { message: "零件或耗材明细创建暂时不可用，请稍后重试" },
      503,
    );
  }
}
