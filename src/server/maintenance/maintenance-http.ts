import "server-only";

import type { NextResponse } from "next/server";

import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";

import {
  MaintenanceError,
  type MaintenanceErrorCode,
} from "./maintenance-errors";

export {
  knowledgeJson as maintenanceJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const ERROR_RESPONSES: Record<MaintenanceErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆的保养记录只读"],
  NOT_FOUND: [404, "记录不存在"],
  RULE_INACTIVE: [409, "规则已停用，不能再记录"],
  RULE_KIND_MISMATCH: [400, "这条规则不接受该类型的记录"],
  DRAFT_NOT_USABLE: [400, "只能使用这辆车已确认的规则草稿"],
  DRAFT_ALREADY_USED: [409, "这份草稿已经建过规则"],
  SERVICE_RECORD_NOT_USABLE: [400, "所选维修记录不属于这辆车"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  IMPORT_INVALID: [400, "CSV 有错误，请先修正后再导入（整批未写入）"],
  IMPORT_EMPTY: [400, "没有可导入的新记录（都是重复的）"],
};

export function maintenanceErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof MaintenanceError)) return null;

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
 * Same gates as every other vehicle-scoped route (same-origin check,
 * authentication, first-login password gate, generic 503), plus the
 * maintenance error messages.
 */
export function withMaintenanceRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: KnowledgeRouteHandler<C>,
) {
  return withKnowledgeRoute<C>(options, async (input) => {
    try {
      return await handler(input);
    } catch (error) {
      const response = maintenanceErrorResponse(error);
      if (response) return response;
      throw error;
    }
  });
}
