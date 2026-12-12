import "server-only";

import type { NextResponse } from "next/server";

import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

import { FinanceError, type FinanceErrorCode } from "./finance-errors";

export {
  knowledgeJson as financeJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<FinanceErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆不能再新增记录"],
  NOT_FOUND: [404, "记录不存在"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  ALREADY_VOIDED: [409, "已经作废"],
  ATTACHMENT_NOT_USABLE: [400, "凭证需为这辆车的有效附件"],
  INVALID: [400, "内容不完整"],
};

export function financeErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof FinanceError)) return null;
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

/** Same gates as every other route (origin, session, password, admin), plus finance messages. */
export function withFinanceRoute<C>(
  options: { adminOnly: boolean; failureMessage: string; readOnly?: boolean },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = financeErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
