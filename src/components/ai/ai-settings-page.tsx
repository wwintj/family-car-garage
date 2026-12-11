"use client";

import { useId, useState, type FormEvent } from "react";
import {
  CircleAlert,
  Pencil,
  PlugZap,
  Plus,
  ServerCog,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast-provider";
import { formatBusinessDateTime } from "@/lib/business-time";
import { AI_CAPABILITY_LABELS } from "@/lib/ai-tasks";
import type {
  AiModelDto,
  AiProviderDto,
  AiRouteDto,
  AiSettingsPageDto,
} from "@/lib/ai-types";

import {
  Badge,
  CheckboxField,
  sendAiRequest,
  TextField,
  toIntegerOrNull,
} from "./ai-form-controls";
import { ModelDialog, ProviderDialog } from "./ai-provider-dialogs";

const COST_STATUS_LABELS = {
  ESTIMATED: "估算",
  ESTIMATED_NO_USAGE: "估算（未返回用量）",
  UNKNOWN_PRICE: "价格未知",
  NONE: "—",
} as const;

const USAGE_STATUS_LABELS = {
  RESERVED: "进行中",
  SUCCEEDED: "成功",
  FAILED: "失败",
} as const;

function Section({
  id,
  title,
  description,
  action,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-foreground text-lg font-semibold" id={id}>
            {title}
          </h2>
          {description ? (
            <p className="text-muted-foreground mt-1 text-sm">{description}</p>
          ) : null}
        </div>
        {action}
      </div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

function GeneralSettings({ data }: { data: AiSettingsPageDto }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const { setting } = data;
  const [form, setForm] = useState({
    isEnabled: setting.isEnabled,
    allowMembers: setting.allowMembers,
    monthlyBudget: setting.monthlyBudget ?? "",
    budgetCurrency: setting.budgetCurrency,
    perUserMonthlyRequestLimit:
      setting.perUserMonthlyRequestLimit === null
        ? ""
        : String(setting.perUserMonthlyRequestLimit),
    maxConcurrentPerUser: String(setting.maxConcurrentPerUser),
  });
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((current) => ({ ...current, [key]: value }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsPending(true);
    const result = await sendAiRequest(
      "/api/admin/ai/settings",
      "PATCH",
      {
        isEnabled: form.isEnabled,
        allowMembers: form.allowMembers,
        monthlyBudget: form.monthlyBudget.trim() || null,
        budgetCurrency: form.budgetCurrency,
        perUserMonthlyRequestLimit: toIntegerOrNull(
          form.perUserMonthlyRequestLimit,
        ),
        maxConcurrentPerUser: Number(form.maxConcurrentPerUser),
      },
      "AI 设置暂时无法保存，请稍后重试",
    );
    setIsPending(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    toast.success("AI 设置已保存");
    router.refresh();
  }

  return (
    <Section
      description="AI 默认关闭。关闭时，车辆、记录等核心功能完全不受影响。"
      id={`${id}-general`}
      title="开关与限额"
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <CheckboxField
            checked={form.isEnabled}
            description="打开后，有权限的用户可以使用 AI 助手。"
            disabled={isPending}
            label="开启 AI"
            onChange={(value) => update("isEnabled", value)}
          />
          <CheckboxField
            checked={form.allowMembers}
            description="不勾选时只有超级管理员可以使用。"
            disabled={isPending}
            label="允许家庭成员使用"
            onChange={(value) => update("allowMembers", value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <TextField
            disabled={isPending}
            hint="留空表示不限。设置后，未填价格的模型会被拒绝调用。"
            id={`${id}-budget`}
            inputMode="decimal"
            label="月度预算"
            onChange={(value) => update("monthlyBudget", value)}
            value={form.monthlyBudget}
          />
          <TextField
            disabled={isPending}
            id={`${id}-currency`}
            label="预算币种"
            maxLength={3}
            onChange={(value) => update("budgetCurrency", value.toUpperCase())}
            required
            value={form.budgetCurrency}
          />
          <TextField
            disabled={isPending}
            hint="留空表示不限。"
            id={`${id}-limit`}
            inputMode="numeric"
            label="每人每月请求数"
            min={1}
            onChange={(value) => update("perUserMonthlyRequestLimit", value)}
            type="number"
            value={form.perUserMonthlyRequestLimit}
          />
          <TextField
            disabled={isPending}
            id={`${id}-concurrency`}
            inputMode="numeric"
            label="每人同时进行的请求"
            max={10}
            min={1}
            onChange={(value) => update("maxConcurrentPerUser", value)}
            required
            type="number"
            value={form.maxConcurrentPerUser}
          />
        </div>
        <div className="flex justify-end">
          <Button disabled={isPending} type="submit">
            {isPending ? "正在保存…" : "保存设置"}
          </Button>
        </div>
      </form>
    </Section>
  );
}

type TestState =
  { status: "pending" } | { status: "done"; ok: boolean; message: string };

function ProviderCard({
  provider,
  onEdit,
  onDelete,
  onAddModel,
  onEditModel,
  onDeleteModel,
}: {
  provider: AiProviderDto;
  onEdit: () => void;
  onDelete: () => void;
  onAddModel: () => void;
  onEditModel: (model: AiModelDto) => void;
  onDeleteModel: (model: AiModelDto) => void;
}) {
  const [test, setTest] = useState<TestState | null>(null);

  async function runTest() {
    setTest({ status: "pending" });
    const result = await sendAiRequest<{
      ok: boolean;
      message?: string;
      availableModelCount?: number;
      configuredModels?: Array<{ modelId: string; listed: boolean }>;
    }>(
      `/api/admin/ai/providers/${encodeURIComponent(provider.id)}/test`,
      "POST",
      undefined,
      "连接测试暂时无法进行",
    );

    if (!result.ok) {
      setTest({ status: "done", ok: false, message: result.message });
      return;
    }

    if (!result.data.ok) {
      setTest({
        status: "done",
        ok: false,
        message: result.data.message ?? "连接失败",
      });
      return;
    }

    const missing = (result.data.configuredModels ?? []).filter(
      (model) => !model.listed,
    );
    setTest({
      status: "done",
      ok: true,
      message:
        `连接成功，服务商返回 ${result.data.availableModelCount ?? 0} 个模型。` +
        (missing.length > 0
          ? `以下已配置的模型不在列表中：${missing
              .map((model) => model.modelId)
              .join("、")}`
          : ""),
    });
  }

  return (
    <li className="border-border rounded-lg border p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-foreground font-semibold break-words">
              {provider.name}
            </h3>
            {provider.isEnabled ? (
              <Badge tone="success">启用</Badge>
            ) : (
              <Badge>已停用</Badge>
            )}
            {provider.isLocalEndpoint ? (
              <Badge tone="primary">本地端点</Badge>
            ) : null}
          </div>
          <p className="text-muted-foreground mt-1 text-sm break-all">
            {provider.baseUrl}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            API Key：
            {provider.apiKeyStatus === "NONE"
              ? "未填写"
              : provider.apiKeyStatus === "UNREADABLE"
                ? "无法解密（主密钥已更换），请重新填写"
                : provider.apiKeyMasked}
            · 超时 {provider.timeoutMs / 1000} 秒
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={test?.status === "pending"}
            onClick={() => void runTest()}
            size="sm"
            variant="outline"
          >
            <PlugZap aria-hidden="true" className="size-4" />
            {test?.status === "pending" ? "测试中…" : "测试连接"}
          </Button>
          <Button onClick={onEdit} size="sm" variant="outline">
            <Pencil aria-hidden="true" className="size-4" />
            编辑
          </Button>
          <Button onClick={onDelete} size="sm" variant="ghost">
            <Trash2 aria-hidden="true" className="size-4" />
            删除
          </Button>
        </div>
      </div>
      {test?.status === "done" ? (
        <div className="mt-3">
          <InlineAlert
            message={test.message}
            variant={test.ok ? "success" : "error"}
          />
        </div>
      ) : null}
      <div className="mt-4 flex items-center justify-between gap-3">
        <h4 className="text-foreground text-sm font-medium">模型</h4>
        <Button onClick={onAddModel} size="sm" variant="ghost">
          <Plus aria-hidden="true" className="size-4" />
          添加模型
        </Button>
      </div>
      {provider.models.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">还没有模型。</p>
      ) : (
        <ul className="divide-border mt-2 divide-y">
          {provider.models.map((model) => (
            <li
              className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              key={model.id}
            >
              <div className="min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-foreground font-medium break-words">
                    {model.displayName}
                  </span>
                  {model.isEnabled ? null : <Badge>已停用</Badge>}
                  {model.supportsJson ? <Badge>JSON</Badge> : null}
                  {model.supportsVision ? <Badge>视觉</Badge> : null}
                  {model.supportsTools ? <Badge>工具</Badge> : null}
                </div>
                <p className="text-muted-foreground mt-1 text-xs break-all">
                  {model.modelId} · 最大输出 {model.maxOutputTokens} ·{" "}
                  {model.inputPricePerMillion !== null &&
                  model.outputPricePerMillion !== null
                    ? `输入 ${model.inputPricePerMillion} / 输出 ${model.outputPricePerMillion} ${model.priceCurrency} 每百万 token`
                    : "价格未填写"}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={() => onEditModel(model)}
                  size="sm"
                  variant="outline"
                >
                  编辑
                </Button>
                <Button
                  onClick={() => onDeleteModel(model)}
                  size="sm"
                  variant="ghost"
                >
                  删除
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function RouteRow({
  route,
  providers,
}: {
  route: AiRouteDto;
  providers: AiProviderDto[];
}) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [primary, setPrimary] = useState(route.route?.primaryModelId ?? "");
  const [fallback, setFallback] = useState(route.route?.fallbackModelId ?? "");
  const [allowCross, setAllowCross] = useState(
    route.route?.allowCrossProviderFallback ?? false,
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function send(method: "PUT" | "DELETE") {
    setError(null);
    setIsPending(true);
    const result = await sendAiRequest(
      `/api/admin/ai/routes/${route.task}`,
      method,
      method === "PUT"
        ? {
            primaryModelId: primary,
            fallbackModelId: fallback || null,
            allowCrossProviderFallback: allowCross,
          }
        : undefined,
      "任务路由暂时无法保存，请稍后重试",
    );
    setIsPending(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    toast.success(method === "PUT" ? "任务路由已保存" : "任务路由已清除");
    router.refresh();
  }

  const options = providers.flatMap((provider) =>
    provider.models.map((model) => (
      <option key={model.id} value={model.id}>
        {provider.name} / {model.displayName}
      </option>
    )),
  );

  return (
    <li className="py-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-foreground font-medium">{route.label}</span>
        {route.available ? null : <Badge>后续里程碑启用</Badge>}
        {route.requires.map((capability) => (
          <Badge key={capability}>需要{AI_CAPABILITY_LABELS[capability]}</Badge>
        ))}
      </div>
      <p className="text-muted-foreground mt-1 text-sm">{route.description}</p>
      {error ? (
        <div className="mt-3">
          <InlineAlert message={error} variant="error" />
        </div>
      ) : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="space-y-1" htmlFor={`${id}-primary`}>
          <span className="text-foreground text-sm">主模型</span>
          <Select
            disabled={isPending}
            id={`${id}-primary`}
            onChange={(event) => setPrimary(event.target.value)}
            value={primary}
          >
            <option value="">未配置</option>
            {options}
          </Select>
          {route.route ? (
            <span className="text-muted-foreground block text-xs">
              当前状态：{route.route.primaryStatus}
            </span>
          ) : null}
        </label>
        <label className="space-y-1" htmlFor={`${id}-fallback`}>
          <span className="text-foreground text-sm">备用模型（可选）</span>
          <Select
            disabled={isPending}
            id={`${id}-fallback`}
            onChange={(event) => setFallback(event.target.value)}
            value={fallback}
          >
            <option value="">不使用</option>
            {options}
          </Select>
          {route.route?.fallbackStatus ? (
            <span className="text-muted-foreground block text-xs">
              当前状态：{route.route.fallbackStatus}
            </span>
          ) : null}
        </label>
      </div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <CheckboxField
          checked={allowCross}
          description="主模型失败时把同一请求发给另一家服务商。"
          disabled={isPending}
          label="允许跨服务商回退"
          onChange={setAllowCross}
        />
        <div className="flex gap-2">
          {route.route ? (
            <Button
              disabled={isPending}
              onClick={() => void send("DELETE")}
              size="sm"
              variant="ghost"
            >
              清除
            </Button>
          ) : null}
          <Button
            disabled={isPending || !primary}
            onClick={() => void send("PUT")}
            size="sm"
          >
            保存路由
          </Button>
        </div>
      </div>
    </li>
  );
}

type DeleteTarget =
  | { kind: "provider"; provider: AiProviderDto }
  | { kind: "model"; model: AiModelDto };

export function AiSettingsPage({ data }: { data: AiSettingsPageDto }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [providerDialog, setProviderDialog] = useState<{
    provider: AiProviderDto | null;
  } | null>(null);
  const [modelDialog, setModelDialog] = useState<{
    providerId: string;
    model: AiModelDto | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  async function confirmDelete() {
    if (!deleteTarget) {
      return;
    }

    setIsDeleting(true);
    const url =
      deleteTarget.kind === "provider"
        ? `/api/admin/ai/providers/${encodeURIComponent(deleteTarget.provider.id)}`
        : `/api/admin/ai/models/${encodeURIComponent(deleteTarget.model.id)}`;
    const result = await sendAiRequest(
      url,
      "DELETE",
      undefined,
      "暂时无法删除，请稍后重试",
    );
    setIsDeleting(false);
    setDeleteTarget(null);

    if (!result.ok) {
      toast.error(result.message);
      return;
    }

    toast.success("已删除");
    router.refresh();
  }

  const { usage } = data;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
          AI 设置
        </h1>
        <p className="text-muted-foreground mt-2">
          自带密钥（BYOK）接入模型服务。只有超级管理员可以查看和修改这里的配置。
        </p>
      </header>

      {data.masterKeyStatus !== "OK" ? (
        <div className="border-danger/20 bg-danger-soft text-danger mt-6 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>
            {data.masterKeyStatus === "MISSING"
              ? "服务器未配置 AI 主密钥（AI_MASTER_KEY），无法保存 API Key，AI 也不能使用。"
              : "服务器的 AI 主密钥格式不正确（需要 32 字节的 base64），AI 不能使用。"}
          </span>
        </div>
      ) : null}

      <GeneralSettings data={data} />

      <Section
        action={
          <Button onClick={() => setProviderDialog({ provider: null })}>
            <Plus aria-hidden="true" className="size-4" />
            添加服务商
          </Button>
        }
        description={
          data.allowlist.length > 0
            ? `本地端点允许列表：${data.allowlist.join("、")}`
            : "服务器未配置本地端点允许列表，只能使用公网 https 服务。"
        }
        id={`${id}-providers`}
        title="服务商与模型"
      >
        {data.providers.length === 0 ? (
          <div className="text-muted-foreground py-6 text-center text-sm">
            <ServerCog
              aria-hidden="true"
              className="text-primary mx-auto mb-3 size-8"
            />
            还没有服务商。添加一个 OpenAI 兼容服务后再配置模型和任务路由。
          </div>
        ) : (
          <ul className="space-y-4">
            {data.providers.map((provider) => (
              <ProviderCard
                key={provider.id}
                onAddModel={() =>
                  setModelDialog({ providerId: provider.id, model: null })
                }
                onDelete={() => setDeleteTarget({ kind: "provider", provider })}
                onDeleteModel={(model) =>
                  setDeleteTarget({ kind: "model", model })
                }
                onEdit={() => setProviderDialog({ provider })}
                onEditModel={(model) =>
                  setModelDialog({ providerId: provider.id, model })
                }
                provider={provider}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section
        description="每项任务选一个主模型，可选一个备用模型。只有超时、限流或服务端错误时才会使用备用模型。"
        id={`${id}-routes`}
        title="任务路由"
      >
        <ul className="divide-border divide-y">
          {data.routes.map((route) => (
            <RouteRow
              key={`${route.task}:${route.route?.primaryModelId ?? ""}:${
                route.route?.fallbackModelId ?? ""
              }`}
              providers={data.providers}
              route={route}
            />
          ))}
        </ul>
      </Section>

      <Section
        description="费用按 token 用量和你填写的价格估算，可能与服务商账单不同。不保存提问和回答内容。"
        id={`${id}-usage`}
        title={`本月用量（${usage.periodMonth}）`}
      >
        <dl className="grid gap-4 sm:grid-cols-4">
          {[
            ["成功", String(usage.succeeded)],
            ["失败", String(usage.failed)],
            ["进行中", String(usage.inFlight)],
            [
              "估算费用",
              usage.costs.length === 0
                ? "0"
                : usage.costs
                    .map((cost) => `${cost.amount} ${cost.currency}`)
                    .join("，"),
            ],
          ].map(([label, value]) => (
            <div className="bg-surface-soft rounded-lg p-4" key={label}>
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="text-foreground mt-1 font-semibold break-words">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {data.setting.monthlyBudget !== null ? (
          <p className="text-muted-foreground mt-3 text-sm">
            预算：已用约 {usage.budgetUsed} / {data.setting.monthlyBudget}{" "}
            {data.setting.budgetCurrency}（不含进行中的预留）
          </p>
        ) : null}
        {usage.unknownPriceCount > 0 ? (
          <p className="text-muted-foreground mt-1 text-sm">
            另有 {usage.unknownPriceCount} 次调用的模型未填写价格，费用未计入。
          </p>
        ) : null}
        {data.recentUsage.length > 0 ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm [&_td]:pr-4 [&_td]:align-top [&_th]:pr-4">
              <thead className="text-muted-foreground text-xs">
                <tr>
                  <th className="py-2 font-normal">时间</th>
                  <th className="py-2 font-normal">用户</th>
                  <th className="py-2 font-normal">模型</th>
                  <th className="py-2 font-normal">状态</th>
                  <th className="py-2 font-normal">Token</th>
                  <th className="py-2 font-normal">费用</th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
                {data.recentUsage.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 whitespace-nowrap">
                      {formatBusinessDateTime(row.startedAt)}
                    </td>
                    <td className="min-w-24 py-2">{row.userName}</td>
                    <td className="min-w-48 py-2 break-words">
                      {row.providerName} / {row.modelId}
                      {row.isFallback ? "（备用）" : ""}
                    </td>
                    <td className="py-2">
                      {USAGE_STATUS_LABELS[row.status]}
                      {row.errorCode ? `（${row.errorCode}）` : ""}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {row.inputTokens ?? "—"} / {row.outputTokens ?? "—"}
                    </td>
                    <td className="py-2 whitespace-nowrap">
                      {row.cost === null || row.costStatus === "NONE"
                        ? COST_STATUS_LABELS[row.costStatus]
                        : `${row.cost} ${row.currency}（${COST_STATUS_LABELS[row.costStatus]}）`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Section>

      {providerDialog ? (
        <ProviderDialog
          key={providerDialog.provider?.id ?? "new"}
          onOpenChange={(open) => {
            if (!open) setProviderDialog(null);
          }}
          open
          provider={providerDialog.provider}
        />
      ) : null}
      {modelDialog ? (
        <ModelDialog
          key={modelDialog.model?.id ?? `new-${modelDialog.providerId}`}
          model={modelDialog.model}
          onOpenChange={(open) => {
            if (!open) setModelDialog(null);
          }}
          open
          providerId={modelDialog.providerId}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="删除"
        description={
          deleteTarget?.kind === "provider"
            ? "删除后无法恢复。服务商下仍有模型时不能删除。历史用量记录会保留。"
            : "删除后无法恢复。正被任务路由使用的模型不能删除。历史用量记录会保留。"
        }
        isPending={isDeleting}
        onConfirm={() => void confirmDelete()}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
        open={deleteTarget !== null}
        title={
          deleteTarget?.kind === "provider"
            ? `删除服务商“${deleteTarget.provider.name}”？`
            : deleteTarget?.kind === "model"
              ? `删除模型“${deleteTarget.model.displayName}”？`
              : "删除"
        }
        variant="danger"
      />
    </div>
  );
}
