import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import { aiErrorResponse } from "@/server/ai/ai-http";
import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";
import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";

import type {
  KnowledgeMutationContext,
  KnowledgeViewer,
} from "./knowledge-actor";
import { KnowledgeError, type KnowledgeErrorCode } from "./knowledge-errors";

export function knowledgeJson(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

const ERROR_RESPONSES: Record<KnowledgeErrorCode, [number, string]> = {
  UNAUTHENTICATED: [401, "登录状态已失效，请重新登录"],
  FORBIDDEN: [403, "没有操作权限"],
  VEHICLE_NOT_FOUND: [404, "车辆不存在"],
  VEHICLE_ARCHIVED: [409, "归档车辆的资料只读"],
  NOT_FOUND: [404, "资料不存在"],
  EMPTY_FILE: [400, "文件是空的"],
  TOO_LARGE: [413, "文件超过大小上限"],
  UNSUPPORTED_TYPE: [
    415,
    "只支持 PDF、JPEG、PNG、WebP 图片和 UTF-8 文本 / Markdown",
  ],
  STORAGE_UNAVAILABLE: [503, "文件存储暂时不可用"],
  FILE_MISSING: [404, "文件不存在"],
  ATTACHMENT_NOT_USABLE: [400, "所选附件不可用（需为这辆车的有效附件）"],
  IN_USE: [409, "附件仍被资料使用，请先归档相关资料"],
  ALREADY_ARCHIVED: [409, "已经归档"],
  NOT_PARSEABLE: [409, "该版本还没有解析出文字"],
  ALREADY_PARSED: [409, "该版本已经解析完成"],
  PARSER_BUSY: [503, "正在解析其他文件，请稍后重试"],
  DRAFT_REVIEWED: [409, "草稿已审核，不能再修改"],
  INVALID_SOURCES: [400, "来源段落无效"],
  NO_CHANGES: [400, "没有需要保存的变化"],
  QUERY_TOO_SHORT: [400, "请输入至少 2 个字的关键词"],
  AI_FAILED: [502, "AI 提取失败"],
};

export function knowledgeErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof KnowledgeError)) {
    return aiErrorResponse(error);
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

type Handler<C> = (input: {
  request: NextRequest;
  actor: KnowledgeMutationContext;
  viewer: KnowledgeViewer;
  context: C;
}) => Promise<Response>;

/**
 * Shared wrapper for knowledge routes: same-origin check for anything that
 * changes data, authentication with the first-login password gate, error
 * mapping, and a generic 503 that never echoes internals.
 */
export function withKnowledgeRoute<C>(
  options: { adminOnly: boolean; failureMessage: string; readOnly?: boolean },
  handler: Handler<C>,
) {
  return async (request: NextRequest, context: C) => {
    if (!options.readOnly && !isTrustedRequestOrigin(request)) {
      return knowledgeJson({ message: "请求来源无效" }, 403);
    }

    try {
      let authenticated;

      try {
        authenticated = await requireUser();
      } catch (error) {
        if (error instanceof AuthenticationError) {
          throw new KnowledgeError("UNAUTHENTICATED");
        }

        if (error instanceof PasswordChangeRequiredError) {
          throw new KnowledgeError("FORBIDDEN");
        }

        throw error;
      }

      if (options.adminOnly && authenticated.user.role !== "SUPER_ADMIN") {
        throw new KnowledgeError("FORBIDDEN");
      }

      return await handler({
        request,
        actor: {
          userId: authenticated.user.id,
          sessionId: authenticated.session.id,
          ...getRequestContext(request),
        },
        viewer: authenticated.user,
        context,
      });
    } catch (error) {
      const known = knowledgeErrorResponse(error);

      if (known) {
        return known;
      }

      console.error("Knowledge request failed");
      return knowledgeJson({ message: options.failureMessage }, 503);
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
  return knowledgeJson(
    { message: issues[0]?.message ?? "参数不符合要求" },
    400,
  );
}

/** RFC 5987 Content-Disposition with an ASCII fallback. */
export function contentDisposition(
  kind: "inline" | "attachment",
  fileName: string,
): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
