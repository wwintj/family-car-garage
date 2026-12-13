/** M12 notification channels: shared labels, limits and pure rules. */

export const NOTIFY_CHANNEL_KINDS = [
  "BARK",
  "WECOM_BOT",
  "WEBHOOK",
  "WEB_PUSH",
] as const;
export type NotifyChannelKindName = (typeof NOTIFY_CHANNEL_KINDS)[number];

export const NOTIFY_CHANNEL_KIND_LABELS: Record<NotifyChannelKindName, string> =
  {
    BARK: "Bark（iOS 推送）",
    WECOM_BOT: "企业微信群机器人",
    WEBHOOK: "通用 Webhook",
    WEB_PUSH: "浏览器推送（本设备）",
  };

export type NotifyChannelStatusName = "ACTIVE" | "PAUSED" | "DISABLED";
export const NOTIFY_CHANNEL_STATUS_LABELS: Record<
  NotifyChannelStatusName,
  string
> = { ACTIVE: "启用", PAUSED: "已暂停", DISABLED: "已停用" };

export type NotifyDeliveryStatusName =
  "PENDING" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
export const NOTIFY_DELIVERY_STATUS_LABELS: Record<
  NotifyDeliveryStatusName,
  string
> = {
  PENDING: "等待发送",
  SENDING: "发送中",
  SENT: "已发送",
  FAILED: "发送失败",
  CANCELLED: "已取消",
};

export const NOTIFY_ERROR_LABELS: Record<string, string> = {
  HTTP_ERROR: "对方服务返回错误",
  REJECTED: "对方服务拒绝了消息",
  GONE: "推送订阅已失效",
  TIMEOUT: "请求超时",
  NETWORK_ERROR: "网络连接失败",
  DNS_FAILED: "无法解析域名",
  ADDRESS_BLOCKED: "地址指向受保护网段，已拦截",
  REDIRECT_BLOCKED: "对方返回了重定向，已拒绝",
  RESPONSE_TOO_LARGE: "响应过大",
  NOT_ALLOWLISTED: "本地地址不在服务器允许列表中",
  KEY_UNAVAILABLE: "服务器密钥不可用",
  PUSH_UNCONFIGURED: "服务器未配置浏览器推送",
  USER_INACTIVE: "用户已停用",
  CHANNEL_DISABLED: "渠道已停用",
  CHANNEL_PAUSED: "渠道已暂停",
  ACCESS_REVOKED: "已无权查看该车辆",
  LOGGED_OUT: "本设备已退出登录",
  TOO_MANY_FAILURES: "连续失败次数过多",
  EXPIRED: "提醒已过期",
  GONE_DISABLED: "推送订阅已失效",
  DEVICE_REASSIGNED: "设备已被其他账号使用",
  KEY_MISMATCH: "服务器密钥已更换",
};

export const MAX_CHANNELS_PER_USER = 10;
/** Retry delays after attempts 1..5; the 6th failure is final. */
export const RETRY_DELAYS_MS = [
  60_000,
  5 * 60_000,
  30 * 60_000,
  2 * 60 * 60_000,
  6 * 60 * 60_000,
] as const;
export const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1;
/** Consecutive failed attempts that pause a channel. */
export const PAUSE_AFTER_FAILURES = 10;
/** Only notifications this recent are forwarded to a channel. */
export const FORWARD_WINDOW_MS = 7 * 24 * 60 * 60_000;
/** A SENDING claim older than this is treated as interrupted. */
export const STALE_CLAIM_MS = 10 * 60_000;
export const DELIVERY_JOB_NAME = "notification-delivery";

export function nextAttemptDelay(attempts: number): number | null {
  if (attempts < 1) return 0;
  return RETRY_DELAYS_MS[attempts - 1] ?? null;
}

export type OutgoingMessage = { title: string; body: string; url: string };

/**
 * What leaves the server. Without "show details" only a generic line goes
 * out (lock screens and group chats); with it, the in-app title and body,
 * which only hold the vehicle name, the item and dates.
 */
export function outgoingMessage(input: {
  showDetails: boolean;
  title: string;
  body: string;
  appUrl: string;
}): OutgoingMessage {
  const url = `${input.appUrl.replace(/\/+$/, "")}/dashboard/notifications`;
  if (!input.showDetails) {
    return {
      title: "家庭车库提醒",
      body: "你有一条新的提醒，请打开应用查看。",
      url,
    };
  }
  return {
    title: input.title.slice(0, 120),
    body: input.body.slice(0, 300),
    url,
  };
}

export const TEST_MESSAGE_TITLE = "家庭车库测试消息";
export const TEST_MESSAGE_BODY = "这是一条测试消息，说明渠道可以收到提醒。";

export type NotifyChannelDto = {
  id: string;
  kind: NotifyChannelKindName;
  label: string;
  hint: string;
  showDetails: boolean;
  status: NotifyChannelStatusName;
  failureCount: number;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
};

export type NotifyDeliveryDto = {
  id: string;
  channelId: string;
  channelLabel: string;
  title: string;
  status: NotifyDeliveryStatusName;
  attempts: number;
  lastError: string | null;
  cancelReason: string | null;
  sentAt: string | null;
  createdAt: string;
};

export type NotifyChannelsPageDto = {
  channels: NotifyChannelDto[];
  deliveries: NotifyDeliveryDto[];
  available: {
    masterKey: boolean;
    webPush: boolean;
    vapidPublicKey: string | null;
  };
};
