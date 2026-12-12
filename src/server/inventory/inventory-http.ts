import "server-only";

import type { NextResponse } from "next/server";

import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

import { InventoryError, type InventoryErrorCode } from "./inventory-errors";

export {
  knowledgeJson as inventoryJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<InventoryErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆不能再关联新的零件记录"],
  NOT_FOUND: [404, "记录不存在"],
  PART_ARCHIVED: [409, "零件已归档，请先恢复"],
  INSUFFICIENT_STOCK: [409, "库存不足，整笔操作未执行"],
  BATCH_NOT_USABLE: [400, "所选批次不属于这个零件或不能用于此操作"],
  ALREADY_OPENED: [409, "这个批次已经标记为开封"],
  RETURN_EXCEEDS_ISSUE: [409, "退回数量超过这次领用尚未退回的数量"],
  SOURCE_NOT_USABLE: [400, "关联的领用记录不可用"],
  NOT_REVERSIBLE: [409, "这类操作不能冲销"],
  ALREADY_REVERSED: [409, "这次操作已经冲销过"],
  HAS_DEPENDENTS: [409, "这次领用已有退回或安装记录，请先处理它们"],
  PURCHASE_IN_USE: [409, "采购的库存已被领用、退货或调整，不能作废"],
  ALREADY_VOIDED: [409, "已经作废"],
  ATTACHMENT_NOT_USABLE: [400, "凭证需为所选车辆的有效附件"],
  IDEMPOTENCY_CONFLICT: [409, "同一提交编号的内容不同，请刷新页面后重试"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  ALREADY_CLOSED: [409, "这一项已经处理过"],
};

export function inventoryErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof InventoryError)) return null;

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
 * first-login password gate, generic 503), plus the inventory messages.
 */
export function withInventoryRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = inventoryErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
