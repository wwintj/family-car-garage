import "server-only";

import {
  withKnowledgeRoute,
  knowledgeJson,
} from "@/server/knowledge/knowledge-http";

import {
  NotifyError,
  TARGET_ERROR_MESSAGES,
  type NotifyErrorCode,
} from "./notify-errors";

export {
  knowledgeJson as notifyJson,
  readJsonBody,
  validationFailure,
} from "@/server/knowledge/knowledge-http";

const RESPONSES: Record<NotifyErrorCode, [number, string]> = {
  NOT_FOUND: [404, "渠道不存在"],
  KEY_UNAVAILABLE: [503, "服务器未配置通知加密密钥，暂时不能添加渠道"],
  PUSH_UNCONFIGURED: [503, "服务器未配置浏览器推送"],
  INVALID_TARGET: [400, "渠道地址不可用"],
  TOO_MANY_CHANNELS: [409, "渠道数量已达上限，请先停用不用的渠道"],
  CHANNEL_DISABLED: [409, "渠道已停用，请重新添加"],
  NOT_PAUSED: [409, "渠道没有暂停"],
  SEND_FAILED: [502, "发送失败"],
};

export function notifyErrorResponse(error: unknown) {
  if (!(error instanceof NotifyError)) return null;
  const [status, message] = RESPONSES[error.code];
  const detail = error.detail
    ? (TARGET_ERROR_MESSAGES[error.detail] ?? null)
    : null;
  return knowledgeJson(
    { code: error.code, message: detail ? `${message}：${detail}` : message },
    status,
  );
}

type Handler<C> = Parameters<typeof withKnowledgeRoute<C>>[1];

/** Same gates as every route (origin, session, password gate, 503). */
export function withNotifyRoute<C>(
  options: { adminOnly?: boolean; failureMessage: string; readOnly?: boolean },
  handler: Handler<C>,
) {
  return withKnowledgeRoute<C>(
    {
      adminOnly: options.adminOnly ?? false,
      failureMessage: options.failureMessage,
      readOnly: options.readOnly,
    },
    async (input) => {
      try {
        return await handler(input);
      } catch (error) {
        const response = notifyErrorResponse(error);
        if (response) return response;
        throw error;
      }
    },
  );
}
