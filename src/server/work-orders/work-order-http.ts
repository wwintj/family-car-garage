import "server-only";

import type { NextResponse } from "next/server";

import { inventoryErrorResponse } from "@/server/inventory/inventory-http";
import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { maintenanceErrorResponse } from "@/server/maintenance/maintenance-http";
import { warrantyErrorResponse } from "@/server/warranty/warranty-http";

import { WorkOrderError, type WorkOrderErrorCode } from "./work-order-errors";

export {
  knowledgeJson as workOrderJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<WorkOrderErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆不能再新建或提交工单"],
  NOT_FOUND: [404, "工单不存在"],
  DRAFT_CLOSED: [409, "这份草稿已经提交或放弃，不能再修改"],
  REVISION_CONFLICT: [409, "草稿已被别人修改，请刷新后再操作"],
  PAYLOAD_TOO_LARGE: [413, "草稿内容过多"],
  INVALID: [400, "工单内容不完整"],
  ATTACHMENT_NOT_USABLE: [400, "所选附件需为这辆车的有效附件"],
  LINE_REPLACED: [409, "这一行已经被更正过，请刷新"],
  NO_CHANGES: [400, "没有需要保存的变化"],
};

export function workOrderErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof WorkOrderError)) {
    return (
      inventoryErrorResponse(error) ??
      maintenanceErrorResponse(error) ??
      warrantyErrorResponse(error)
    );
  }

  const [status, message] = ERROR_RESPONSES[error.code];
  return knowledgeJson(
    {
      code: error.code,
      message: error.detail ? `${message}：${error.detail}` : message,
    },
    status,
  );
}

type KnowledgeRouteHandler<C> = Parameters<typeof withKnowledgeRoute<C>>[1];

/**
 * Same gates as every other route (same-origin check, authentication,
 * first-login password gate, generic 503). Stock, maintenance and package
 * errors raised inside a work order keep their own messages.
 */
export function withWorkOrderRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = workOrderErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
