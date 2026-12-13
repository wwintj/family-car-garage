"use client";

import { useState, useSyncExternalStore } from "react";
import { BellRing, Pause, Play, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  Badge,
  CheckboxField,
  Field,
  sendJsonRequest,
  TextField,
} from "@/components/forms/form-controls";
import { pushSupported, subscribePush } from "@/components/pwa/pwa-client";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  NOTIFY_CHANNEL_KIND_LABELS,
  NOTIFY_CHANNEL_STATUS_LABELS,
  NOTIFY_DELIVERY_STATUS_LABELS,
  NOTIFY_ERROR_LABELS,
  type NotifyChannelDto,
  type NotifyChannelKindName,
  type NotifyChannelsPageDto,
} from "@/lib/notify-types";

const FORM_KINDS: Exclude<NotifyChannelKindName, "WEB_PUSH">[] = [
  "BARK",
  "WECOM_BOT",
  "WEBHOOK",
];

const KIND_HINTS: Record<Exclude<NotifyChannelKindName, "WEB_PUSH">, string> = {
  BARK: "在 iPhone 的 Bark App 里复制设备密钥；自建服务器请填自己的地址（需要服务器允许）。",
  WECOM_BOT:
    "企业微信群 → 添加群机器人 → 复制 Webhook 地址。群里所有人都能看到消息。",
  WEBHOOK:
    "消息以 JSON POST 到这个 https 地址，带 HMAC 签名；签名密钥只显示一次。",
};

function statusTone(status: NotifyChannelDto["status"]) {
  return status === "ACTIVE"
    ? "success"
    : status === "PAUSED"
      ? "danger"
      : "neutral";
}

function errorLabel(code: string | null) {
  return code ? (NOTIFY_ERROR_LABELS[code] ?? code) : null;
}

const noSubscribe = () => () => {};

export function NotifyChannelsPage({ data }: { data: NotifyChannelsPageDto }) {
  const router = useRouter();
  const toast = useToast();
  const [kind, setKind] =
    useState<Exclude<NotifyChannelKindName, "WEB_PUSH">>("BARK");
  const [label, setLabel] = useState("");
  const [serverUrl, setServerUrl] = useState("https://api.day.app");
  const [deviceKey, setDeviceKey] = useState("");
  const [url, setUrl] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [pending, setPending] = useState(false);
  // Read after hydration: the server cannot know what this browser supports.
  const canPush = useSyncExternalStore(noSubscribe, pushSupported, () => false);
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disableTarget, setDisableTarget] = useState<NotifyChannelDto | null>(
    null,
  );

  const active = data.channels.filter(
    (channel) => channel.status !== "DISABLED",
  );
  const disabled = data.channels.filter(
    (channel) => channel.status === "DISABLED",
  );

  async function request(
    path: string,
    method: "POST" | "PATCH",
    body: unknown,
    fallback: string,
  ) {
    setPending(true);
    const result = await sendJsonRequest<{
      message?: string;
      webhookSecret?: string | null;
    }>(path, method, body, fallback);
    setPending(false);
    if (!result.ok) {
      toast.error(result.message);
      return null;
    }
    if (result.data.message) toast.success(result.data.message);
    router.refresh();
    return result.data;
  }

  async function addChannel(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const body =
      kind === "BARK"
        ? { kind, label, showDetails, serverUrl, deviceKey }
        : { kind, label, showDetails, url };
    setPending(true);
    const result = await sendJsonRequest<{ webhookSecret?: string | null }>(
      "/api/notification-channels",
      "POST",
      body,
      "暂时无法添加通知渠道，请稍后重试",
    );
    setPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    toast.success("已添加通知渠道");
    setSecret(result.data.webhookSecret ?? null);
    setLabel("");
    setDeviceKey("");
    setUrl("");
    router.refresh();
  }

  async function addThisDevice() {
    if (!data.available.vapidPublicKey) return;
    setError(null);
    try {
      const subscription = await subscribePush(data.available.vapidPublicKey);
      await request(
        "/api/notification-channels",
        "POST",
        {
          kind: "WEB_PUSH",
          label: label.trim() || "这台设备",
          showDetails,
          subscription,
        },
        "暂时无法开启本设备推送，请稍后重试",
      );
    } catch {
      setError(
        "浏览器没有开启推送：可能拒绝了通知权限、处于无痕模式，或浏览器不支持。",
      );
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header>
        <Link
          className="text-muted-foreground text-sm hover:underline"
          href="/dashboard/notifications"
        >
          ← 通知与提醒
        </Link>
        <h1 className="text-foreground mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          通知渠道
        </h1>
        <p className="text-muted-foreground mt-2">
          站内通知生成后，再转发到你自己的手机或群里。只有你能看到和管理自己的渠道。
        </p>
      </header>

      <div className="border-border bg-surface text-muted-foreground mt-4 rounded-xl border p-4 text-sm">
        <p>
          默认只发送“你有一条新的提醒”，不含车辆名称；勾选“显示详情”后才发送车辆名称和保养项目。任何时候都不发送
          VIN、车牌、金额、备注和附件。
        </p>
        <p className="mt-2">
          失去车辆权限、账号停用或停用渠道后，未发送的消息会取消；已经发出的无法撤回。
        </p>
      </div>

      {!data.available.masterKey ? (
        <div className="mt-4">
          <InlineAlert
            message="服务器还没有配置通知加密密钥（NOTIFY_MASTER_KEY），暂时不能添加渠道。站内通知不受影响。"
            variant="error"
          />
        </div>
      ) : null}

      <section aria-labelledby="channels-heading" className="mt-6">
        <h2 className="text-foreground font-semibold" id="channels-heading">
          我的渠道
        </h2>
        {active.length === 0 ? (
          <p className="border-border bg-surface text-muted-foreground mt-3 rounded-xl border p-5 text-sm">
            还没有渠道。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {active.map((channel) => (
              <li
                className="border-border bg-surface rounded-xl border p-4"
                key={channel.id}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-foreground flex flex-wrap items-center gap-2 font-medium">
                      {channel.label}
                      <Badge tone={statusTone(channel.status)}>
                        {NOTIFY_CHANNEL_STATUS_LABELS[channel.status]}
                      </Badge>
                    </p>
                    <p className="text-muted-foreground mt-1 text-sm break-all">
                      {NOTIFY_CHANNEL_KIND_LABELS[channel.kind]} ·{" "}
                      {channel.hint}
                    </p>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {channel.lastSuccessAt
                        ? `上次成功 ${formatBusinessDateTime(channel.lastSuccessAt)}`
                        : "还没有成功发送"}
                      {channel.failureCount > 0
                        ? ` · 连续失败 ${channel.failureCount} 次`
                        : ""}
                    </p>
                    <div className="mt-2">
                      <CheckboxField
                        checked={channel.showDetails}
                        disabled={pending}
                        label="显示详情（车辆名称和项目）"
                        onChange={(checked) =>
                          void request(
                            `/api/notification-channels/${channel.id}`,
                            "PATCH",
                            { showDetails: checked },
                            "暂时无法保存，请稍后重试",
                          )
                        }
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {channel.status === "PAUSED" ? (
                      <Button
                        disabled={pending}
                        onClick={() =>
                          void request(
                            `/api/notification-channels/${channel.id}`,
                            "PATCH",
                            { resume: true },
                            "暂时无法恢复，请稍后重试",
                          )
                        }
                        size="sm"
                        variant="outline"
                      >
                        <Play aria-hidden="true" className="size-4" />
                        恢复
                      </Button>
                    ) : null}
                    <Button
                      disabled={pending}
                      onClick={() =>
                        void request(
                          `/api/notification-channels/${channel.id}/test`,
                          "POST",
                          {},
                          "测试消息发送失败",
                        )
                      }
                      size="sm"
                      variant="outline"
                    >
                      <Send aria-hidden="true" className="size-4" />
                      发送测试
                    </Button>
                    <Button
                      disabled={pending}
                      onClick={() => setDisableTarget(channel)}
                      size="sm"
                      variant="outline"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                      停用
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {data.available.masterKey ? (
        <section
          aria-labelledby="add-heading"
          className="border-border bg-surface mt-6 rounded-xl border p-4 sm:p-5"
        >
          <h2 className="text-foreground font-semibold" id="add-heading">
            添加渠道
          </h2>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button
              disabled={pending || !data.available.webPush || !canPush}
              onClick={() => void addThisDevice()}
              type="button"
              variant="outline"
            >
              <BellRing aria-hidden="true" className="size-4" />
              在这台设备上开启浏览器推送
            </Button>
            <span className="text-muted-foreground text-xs">
              {data.available.webPush
                ? "需要允许通知权限；iPhone 需先“添加到主屏幕”。退出登录时会自动关闭本设备推送。"
                : "服务器未配置浏览器推送（VAPID 密钥），可以使用下面的渠道。"}
            </span>
          </div>

          <form
            className="mt-5 grid gap-4 sm:grid-cols-2"
            onSubmit={addChannel}
          >
            <Field id="channel-kind" label="类型">
              <Select
                id="channel-kind"
                onChange={(event) => setKind(event.target.value as typeof kind)}
                value={kind}
              >
                {FORM_KINDS.map((item) => (
                  <option key={item} value={item}>
                    {NOTIFY_CHANNEL_KIND_LABELS[item]}
                  </option>
                ))}
              </Select>
            </Field>
            <TextField
              id="channel-label"
              label="名称"
              maxLength={60}
              onChange={setLabel}
              placeholder="例如：我的 iPhone"
              required
              value={label}
            />
            {kind === "BARK" ? (
              <>
                <TextField
                  id="channel-server"
                  label="Bark 服务器"
                  onChange={setServerUrl}
                  value={serverUrl}
                />
                <TextField
                  autoComplete="off"
                  id="channel-device"
                  label="设备密钥"
                  onChange={setDeviceKey}
                  required
                  value={deviceKey}
                />
              </>
            ) : (
              <div className="sm:col-span-2">
                <TextField
                  autoComplete="off"
                  id="channel-url"
                  label={
                    kind === "WECOM_BOT" ? "Webhook 地址" : "接收地址（https）"
                  }
                  onChange={setUrl}
                  required
                  value={url}
                />
              </div>
            )}
            <p className="text-muted-foreground text-xs sm:col-span-2">
              {KIND_HINTS[kind]} 地址和密钥加密保存，页面只显示尾号。
            </p>
            <div className="sm:col-span-2">
              <CheckboxField
                checked={showDetails}
                description="不勾选时只发送“你有一条新的提醒”。"
                label="消息里显示车辆名称和项目"
                onChange={setShowDetails}
              />
            </div>
            {error ? (
              <div className="sm:col-span-2">
                <InlineAlert message={error} variant="error" />
              </div>
            ) : null}
            <div className="sm:col-span-2">
              <Button disabled={pending} type="submit">
                添加
              </Button>
            </div>
          </form>

          {secret ? (
            <div className="border-primary/40 mt-4 rounded-lg border p-3 text-sm">
              <p className="text-foreground font-medium">
                Webhook 签名密钥（只显示这一次，请复制保存）
              </p>
              <code className="mt-1 block break-all">{secret}</code>
              <p className="text-muted-foreground mt-1 text-xs">
                校验方法：HMAC-SHA256(密钥, 时间戳 + “.” + 请求体)，与请求头
                x-fcg-signature 比较；x-fcg-delivery 可用于去重。
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="deliveries-heading" className="mt-6">
        <h2 className="text-foreground font-semibold" id="deliveries-heading">
          最近发送
        </h2>
        {data.deliveries.length === 0 ? (
          <p className="border-border bg-surface text-muted-foreground mt-3 rounded-xl border p-5 text-sm">
            还没有发送记录。后台任务运行后会出现在这里。
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.deliveries.map((delivery) => (
              <li
                className="border-border bg-surface flex flex-col gap-1 rounded-xl border p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                key={delivery.id}
              >
                <div className="min-w-0">
                  <p className="text-foreground truncate">{delivery.title}</p>
                  <p className="text-muted-foreground text-xs">
                    {delivery.channelLabel} ·{" "}
                    {formatBusinessDateTime(
                      delivery.sentAt ?? delivery.createdAt,
                    )}
                    {delivery.attempts > 1
                      ? ` · 第 ${delivery.attempts} 次`
                      : ""}
                    {errorLabel(delivery.cancelReason ?? delivery.lastError)
                      ? ` · ${errorLabel(delivery.cancelReason ?? delivery.lastError)}`
                      : ""}
                  </p>
                </div>
                <Badge
                  tone={
                    delivery.status === "SENT"
                      ? "success"
                      : delivery.status === "FAILED"
                        ? "danger"
                        : "neutral"
                  }
                >
                  {NOTIFY_DELIVERY_STATUS_LABELS[delivery.status]}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      {disabled.length > 0 ? (
        <details className="mt-6">
          <summary className="text-muted-foreground cursor-pointer text-sm">
            已停用的渠道（{disabled.length}）
          </summary>
          <ul className="mt-2 space-y-1 text-sm">
            {disabled.map((channel) => (
              <li className="text-muted-foreground" key={channel.id}>
                <Pause aria-hidden="true" className="mr-1 inline size-3" />
                {channel.label} · {NOTIFY_CHANNEL_KIND_LABELS[channel.kind]} ·{" "}
                {errorLabel(channel.disabledReason) ??
                  (channel.disabledReason === "USER" ? "手动停用" : "已停用")}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <p className="text-muted-foreground mt-6 text-xs">
        日历软件：在{" "}
        <Link
          className="text-primary hover:underline"
          href="/dashboard/calendar"
        >
          养护日历
        </Link>{" "}
        导出 ICS 文件。
      </p>

      <ConfirmDialog
        confirmLabel="停用"
        description="停用后不能恢复，未发送的消息会取消。需要时可以重新添加。"
        isPending={pending}
        onConfirm={() => {
          const target = disableTarget;
          setDisableTarget(null);
          if (target) {
            void request(
              `/api/notification-channels/${target.id}/disable`,
              "POST",
              {},
              "暂时无法停用，请稍后重试",
            );
          }
        }}
        onOpenChange={(open) => {
          if (!open) setDisableTarget(null);
        }}
        open={disableTarget !== null}
        title={`停用“${disableTarget?.label ?? ""}”？`}
        variant="danger"
      />
    </div>
  );
}
