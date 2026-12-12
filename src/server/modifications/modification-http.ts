import "server-only";

import type { NextResponse } from "next/server";

import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

import {
  ModificationError,
  type ModificationErrorCode,
} from "./modification-errors";

export {
  knowledgeJson as modificationJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<ModificationErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆不能再新增改装记录"],
  NOT_FOUND: [404, "改装项目不存在"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  TARGET_NOT_USABLE: [400, "关联对象不属于这辆车或已作废"],
  ALREADY_LINKED: [409, "这项已经关联过"],
  ALREADY_VOIDED: [409, "已经作废"],
  SPEC_REJECTED: [400, "配置参数不能保存"],
};

export function modificationErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof ModificationError)) return null;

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

/** Same gates as every other route, plus the modification messages. */
export function withModificationRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = modificationErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
