export type NotifyErrorCode =
  | "NOT_FOUND"
  | "KEY_UNAVAILABLE"
  | "PUSH_UNCONFIGURED"
  | "INVALID_TARGET"
  | "TOO_MANY_CHANNELS"
  | "CHANNEL_DISABLED"
  | "NOT_PAUSED"
  | "SEND_FAILED";

export class NotifyError extends Error {
  constructor(
    readonly code: NotifyErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "NotifyError";
  }
}

export const TARGET_ERROR_MESSAGES: Record<string, string> = {
  INVALID_URL: "地址格式不正确",
  CREDENTIALS_IN_URL: "地址中不能包含用户名或密码",
  PROTOCOL_NOT_ALLOWED: "只允许 https 地址（服务器允许的本地地址除外）",
  ADDRESS_BLOCKED: "地址指向内网、回环或云元数据等受保护网段",
  INVALID_DEVICE_KEY: "Bark 设备密钥格式不正确",
  INVALID_WECOM_URL: "请粘贴企业微信群机器人的完整 Webhook 地址",
  UNKNOWN_PUSH_SERVICE: "不是已知的浏览器推送服务",
  INVALID_SUBSCRIPTION: "浏览器推送订阅无效",
};
