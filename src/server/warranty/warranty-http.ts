import "server-only";

import type { NextResponse } from "next/server";

import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

import { WarrantyError, type WarrantyErrorCode } from "./warranty-errors";

export {
  knowledgeJson as warrantyJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<WarrantyErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆不能再新增记录"],
  NOT_FOUND: [404, "记录不存在"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  ATTACHMENT_NOT_USABLE: [400, "附件需为这辆车的有效附件"],
  RECORD_NOT_USABLE: [400, "所选维修记录或明细不属于这辆车"],
  PACKAGE_NOT_USABLE: [409, "套餐不能用于这次维修"],
  PACKAGE_EXHAUSTED: [409, "套餐次数已用完"],
  POLICY_NOT_USABLE: [400, "所选质保或索赔不属于这辆车，或已作废"],
  ALREADY_VOIDED: [409, "已经作废"],
  INVALID: [400, "内容不完整"],
};

export function warrantyErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof WarrantyError)) return null;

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

/** Same gates as every other route, plus the warranty messages. */
export function withWarrantyRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = warrantyErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
