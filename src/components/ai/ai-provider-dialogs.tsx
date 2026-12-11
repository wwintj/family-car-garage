"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import type { AiModelDto, AiProviderDto } from "@/lib/ai-types";

import { CheckboxField, sendAiRequest, TextField } from "./ai-form-controls";

function useSubmit() {
  const router = useRouter();
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function submit(
    url: string,
    method: "POST" | "PATCH",
    body: unknown,
    success: string,
    onDone: () => void,
  ) {
    setError(null);
    setIsPending(true);
    const result = await sendAiRequest(
      url,
      method,
      body,
      "暂时无法保存，请稍后重试",
    );
    setIsPending(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    onDone();
    toast.success(success);
    router.refresh();
  }

  return { error, setError, isPending, submit };
}

function DialogFooter({
  formId,
  isPending,
  onCancel,
}: {
  formId: string;
  isPending: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <Button disabled={isPending} onClick={onCancel} variant="outline">
        取消
      </Button>
      <Button disabled={isPending} form={formId} type="submit">
        {isPending ? "正在保存…" : "保存"}
      </Button>
    </div>
  );
}

export function ProviderDialog({
  provider,
  open,
  onOpenChange,
}: {
  provider: AiProviderDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useSubmit();
  const [form, setForm] = useState({
    name: provider?.name ?? "",
    baseUrl: provider?.baseUrl ?? "https://",
    isLocalEndpoint: provider?.isLocalEndpoint ?? false,
    timeoutSeconds: String((provider?.timeoutMs ?? 30_000) / 1000),
    isEnabled: provider?.isEnabled ?? true,
    apiKey: "",
    clearKey: false,
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const formId = `${id}-provider`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const base = {
      name: form.name,
      baseUrl: form.baseUrl,
      isLocalEndpoint: form.isLocalEndpoint,
      timeoutMs: Math.round(Number(form.timeoutSeconds) * 1000),
      isEnabled: form.isEnabled,
    };
    const apiKey = form.apiKey.trim();
    const close = () => onOpenChange(false);

    if (provider) {
      void submit(
        `/api/admin/ai/providers/${encodeURIComponent(provider.id)}`,
        "PATCH",
        apiKey
          ? { ...base, apiKeyAction: "replace", apiKey }
          : { ...base, apiKeyAction: form.clearKey ? "clear" : "keep" },
        "服务商已保存",
        close,
      );
    } else {
      void submit(
        "/api/admin/ai/providers",
        "POST",
        { ...base, apiKey: apiKey || null },
        "服务商已添加",
        close,
      );
    }
  }

  return (
    <Dialog
      className="max-w-xl"
      description="目前支持 OpenAI 兼容接口。API Key 加密保存，保存后不会再显示。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={(next) => {
        if (!isPending) onOpenChange(next);
      }}
      open={open}
      title={provider ? "编辑服务商" : "添加服务商"}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          disabled={isPending}
          id={`${id}-name`}
          label="名称"
          maxLength={60}
          onChange={(value) => update("name", value)}
          required
          value={form.name}
        />
        <TextField
          disabled={isPending}
          hint="例如 https://api.example.com/v1。只允许 https；指向内网或云元数据地址会被拒绝。"
          id={`${id}-url`}
          inputMode="url"
          label="Base URL"
          maxLength={500}
          onChange={(value) => update("baseUrl", value)}
          required
          value={form.baseUrl}
        />
        <CheckboxField
          checked={form.isLocalEndpoint}
          description="自建或本机模型服务。必须由服务器管理员把地址加入允许列表才能使用。"
          disabled={isPending}
          label="本地端点"
          onChange={(value) => update("isLocalEndpoint", value)}
        />
        <TextField
          autoComplete="off"
          disabled={isPending}
          hint={
            provider?.apiKeyMasked
              ? `当前：${provider.apiKeyMasked}。留空表示不修改。`
              : "本地端点可以不填。"
          }
          id={`${id}-key`}
          label={provider ? "新的 API Key" : "API Key"}
          maxLength={500}
          onChange={(value) => update("apiKey", value)}
          spellCheck={false}
          type="password"
          value={form.apiKey}
        />
        {provider?.apiKeyMasked && !form.apiKey.trim() ? (
          <CheckboxField
            checked={form.clearKey}
            disabled={isPending}
            label="清除已保存的 API Key"
            onChange={(value) => update("clearKey", value)}
          />
        ) : null}
        <TextField
          disabled={isPending}
          id={`${id}-timeout`}
          inputMode="numeric"
          label="超时（秒）"
          max={120}
          min={1}
          onChange={(value) => update("timeoutSeconds", value)}
          required
          type="number"
          value={form.timeoutSeconds}
        />
        <CheckboxField
          checked={form.isEnabled}
          disabled={isPending}
          label="启用"
          onChange={(value) => update("isEnabled", value)}
        />
      </form>
    </Dialog>
  );
}

export function ModelDialog({
  providerId,
  model,
  open,
  onOpenChange,
}: {
  providerId: string;
  model: AiModelDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useSubmit();
  const [form, setForm] = useState({
    modelId: model?.modelId ?? "",
    displayName: model?.displayName ?? "",
    supportsVision: model?.supportsVision ?? false,
    supportsJson: model?.supportsJson ?? false,
    supportsTools: model?.supportsTools ?? false,
    inputPricePerMillion: model?.inputPricePerMillion ?? "",
    outputPricePerMillion: model?.outputPricePerMillion ?? "",
    priceCurrency: model?.priceCurrency ?? "CNY",
    maxOutputTokens: String(model?.maxOutputTokens ?? 1024),
    isEnabled: model?.isEnabled ?? true,
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((current) => ({ ...current, [key]: value }));
  const formId = `${id}-model`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = {
      ...form,
      inputPricePerMillion: form.inputPricePerMillion.trim() || null,
      outputPricePerMillion: form.outputPricePerMillion.trim() || null,
      maxOutputTokens: Number(form.maxOutputTokens),
    };
    const close = () => onOpenChange(false);

    if (model) {
      void submit(
        `/api/admin/ai/models/${encodeURIComponent(model.id)}`,
        "PATCH",
        body,
        "模型已保存",
        close,
      );
    } else {
      void submit(
        `/api/admin/ai/providers/${encodeURIComponent(providerId)}/models`,
        "POST",
        body,
        "模型已添加",
        close,
      );
    }
  }

  return (
    <Dialog
      className="max-w-xl"
      description="能力由你声明，系统按任务需要的能力选择模型。价格用于估算费用，可以不填。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={(next) => {
        if (!isPending) onOpenChange(next);
      }}
      open={open}
      title={model ? "编辑模型" : "添加模型"}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            disabled={isPending}
            id={`${id}-model-id`}
            label="模型 ID"
            maxLength={200}
            onChange={(value) => update("modelId", value)}
            required
            spellCheck={false}
            value={form.modelId}
          />
          <TextField
            disabled={isPending}
            id={`${id}-display`}
            label="显示名称"
            maxLength={100}
            onChange={(value) => update("displayName", value)}
            required
            value={form.displayName}
          />
        </div>
        <fieldset className="space-y-3">
          <legend className="text-foreground text-sm font-medium">能力</legend>
          <CheckboxField
            checked={form.supportsJson}
            disabled={isPending}
            label="JSON 输出"
            onChange={(value) => update("supportsJson", value)}
          />
          <CheckboxField
            checked={form.supportsVision}
            disabled={isPending}
            label="视觉（图片输入）"
            onChange={(value) => update("supportsVision", value)}
          />
          <CheckboxField
            checked={form.supportsTools}
            disabled={isPending}
            label="工具调用"
            onChange={(value) => update("supportsTools", value)}
          />
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            disabled={isPending}
            hint="每百万 token"
            id={`${id}-in-price`}
            inputMode="decimal"
            label="输入价格"
            onChange={(value) => update("inputPricePerMillion", value)}
            value={form.inputPricePerMillion}
          />
          <TextField
            disabled={isPending}
            hint="每百万 token"
            id={`${id}-out-price`}
            inputMode="decimal"
            label="输出价格"
            onChange={(value) => update("outputPricePerMillion", value)}
            value={form.outputPricePerMillion}
          />
          <TextField
            disabled={isPending}
            id={`${id}-currency`}
            label="币种"
            maxLength={3}
            onChange={(value) => update("priceCurrency", value.toUpperCase())}
            required
            value={form.priceCurrency}
          />
        </div>
        <TextField
          disabled={isPending}
          hint="同时也是预算预留时按最大输出估算的上限。"
          id={`${id}-max-out`}
          inputMode="numeric"
          label="最大输出 token"
          max={32000}
          min={1}
          onChange={(value) => update("maxOutputTokens", value)}
          required
          type="number"
          value={form.maxOutputTokens}
        />
        <CheckboxField
          checked={form.isEnabled}
          disabled={isPending}
          label="启用"
          onChange={(value) => update("isEnabled", value)}
        />
      </form>
    </Dialog>
  );
}
