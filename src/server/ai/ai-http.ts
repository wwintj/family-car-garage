import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { AI_UNAVAILABLE_MESSAGES } from "@/lib/ai-tasks";
import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";

import type { AiActorSnapshot } from "./ai-actor";
import { AiError, type AiErrorCode } from "./ai-errors";

export function aiJson(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function requireAiActor(adminOnly: boolean): Promise<AiActorSnapshot> {
  try {
    const authenticated = await requireUser();

    if (adminOnly && authenticated.user.role !== "SUPER_ADMIN") {
      throw new AiError("FORBIDDEN");
    }

    return {
      userId: authenticated.user.id,
      sessionId: authenticated.session.id,
    };
  } catch (error) {
    if (error instanceof AuthenticationError) {
      throw new AiError("UNAUTHENTICATED");
    }

    if (error instanceof PasswordChangeRequiredError) {
      throw new AiError("FORBIDDEN");
    }

    throw error;
  }
}

export const requireAiAdminSnapshot = () => requireAiActor(true);
export const requireAiUserSnapshot = () => requireAiActor(false);

const ERROR_RESPONSES: Record<AiErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  AI_DISABLED: [409, AI_UNAVAILABLE_MESSAGES.DISABLED],
  MASTER_KEY_MISSING: [409, AI_UNAVAILABLE_MESSAGES.MASTER_KEY_MISSING],
  MEMBERS_NOT_ALLOWED: [403, AI_UNAVAILABLE_MESSAGES.MEMBERS_NOT_ALLOWED],
  NO_ROUTE: [409, AI_UNAVAILABLE_MESSAGES.NO_ROUTE],
  API_KEY_MISSING: [409, "服务商尚未填写 API Key"],
  API_KEY_UNREADABLE: [
    409,
    "服务商的 API Key 无法解密（主密钥可能已更换），请超级管理员重新填写",
  ],
  CONCURRENCY_LIMIT: [429, "进行中的 AI 请求过多，请等上一个请求完成"],
  USER_QUOTA_EXCEEDED: [429, "本月 AI 请求次数已用完"],
  BUDGET_PRICE_UNKNOWN: [
    409,
    "已设置月度预算，但该模型未填写价格（或币种与预算不同），无法估算费用，已拒绝调用",
  ],
  BUDGET_EXCEEDED: [429, "本月 AI 预算已用完（按估算费用）"],
  PROVIDER_FAILED: [502, "AI 服务调用失败"],
  PROVIDER_NOT_FOUND: [404, "服务商不存在"],
  MODEL_NOT_FOUND: [404, "模型不存在"],
  NAME_TAKEN: [409, "服务商名称已被使用"],
  MODEL_TAKEN: [409, "该服务商下已有相同的模型 ID"],
  IN_USE: [409, "仍在使用中，无法删除"],
  INVALID_ROUTE: [400, "任务路由配置无效"],
  UNSAFE_URL: [400, "Base URL 未通过安全检查"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  DRAFT_NOT_FOUND: [404, "草稿不存在"],
  DRAFT_CLOSED: [409, "这份草稿已经确认或放弃"],
  DRAFT_IN_PROGRESS: [
    409,
    "这份草稿正在确认中。如果上次确认被中断，请先到记录列表核对是否已经写入，10 分钟后可以重新确认",
  ],
  INVALID_OUTPUT: [
    502,
    "AI 返回的内容无法识别，请换一种描述或换一张更清晰的图片",
  ],
  IMAGE_NOT_USABLE: [
    400,
    "图片需要是这辆车的有效 PNG / JPEG / WebP 附件，且不超过 4 MB",
  ],
  CONFIRM_INVALID: [400, "内容不符合要求"],
  CONSENT_REQUIRED: [
    400,
    "发送图片前需要勾选同意（图片中的车牌、VIN 等不会被遮蔽）",
  ],
};

export function aiErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof AiError)) {
    return null;
  }

  const [status, message] = ERROR_RESPONSES[error.code];

  return aiJson(
    {
      code: error.code,
      message: error.detail ? `${message}：${error.detail}` : message,
    },
    status,
  );
}

type Handler<C> = (input: {
  request: NextRequest;
  actor: AiActorSnapshot;
  context: C;
}) => Promise<NextResponse>;

/**
 * Shared wrapper for AI routes: same-origin check, authentication (and the
 * first-login password gate), known-error mapping, and a generic 503 that
 * never echoes internal details.
 */
export function withAiRoute<C>(
  options: { adminOnly: boolean; failureMessage: string },
  handler: Handler<C>,
) {
  return async (request: NextRequest, context: C) => {
    if (!isTrustedRequestOrigin(request)) {
      return aiJson({ message: "请求来源无效" }, 403);
    }

    try {
      const actor = await requireAiActor(options.adminOnly);
      return await handler({ request, actor, context });
    } catch (error) {
      const known = aiErrorResponse(error);

      if (known) {
        return known;
      }

      console.error("AI request failed");
      return aiJson({ message: options.failureMessage }, 503);
    }
  };
}

export async function readJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export function validationFailure(issues: Array<{ message: string }>) {
  return aiJson({ message: issues[0]?.message ?? "参数不符合要求" }, 400);
}
