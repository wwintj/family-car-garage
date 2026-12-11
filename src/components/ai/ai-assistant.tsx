"use client";

import { useId, useState, type FormEvent } from "react";
import { Bot, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Textarea } from "@/components/ui/textarea";
import { AI_UNAVAILABLE_MESSAGES } from "@/lib/ai-tasks";
import type { AiAskResultDto, AiAssistantStateDto } from "@/lib/ai-types";

import { sendAiRequest } from "./ai-form-controls";

const MAX_PROMPT = 4000;

const COST_LABELS = {
  ESTIMATED: "估算",
  ESTIMATED_NO_USAGE: "估算（服务商未返回用量）",
  UNKNOWN_PRICE: "价格未填写，未计费用",
} as const;

export function AiAssistant({ state }: { state: AiAssistantStateDto }) {
  const id = useId();
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<AiAskResultDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending || !prompt.trim()) {
      return;
    }

    setError(null);
    setIsPending(true);
    const response = await sendAiRequest<AiAskResultDto>(
      "/api/ai/ask",
      "POST",
      { task: "GENERAL_CHAT", prompt },
      "AI 暂时不可用，请稍后重试",
    );
    setIsPending(false);

    if (!response.ok) {
      setError(response.message);
      return;
    }

    setResult(response.data);
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            AI 助手
          </h1>
          <span className="bg-primary-soft text-primary rounded-full px-2.5 py-0.5 text-xs font-medium">
            预览
          </span>
        </div>
        <p className="text-muted-foreground mt-2">
          单轮问答。AI 目前不能查看或修改系统中的记录，回答仅供参考。
        </p>
      </header>

      {!state.available ? (
        <div className="border-border bg-surface mt-8 rounded-xl border px-6 py-12 text-center shadow-sm">
          <Bot aria-hidden="true" className="text-primary mx-auto size-9" />
          <h2 className="text-foreground mt-4 font-semibold">AI 暂不可用</h2>
          <p className="text-muted-foreground mt-2 text-sm">
            {state.reason ? AI_UNAVAILABLE_MESSAGES[state.reason] : null}
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            车辆、加油充电、维修保养等功能不受影响。
          </p>
          {state.isAdmin ? (
            <Link
              className={buttonVariants({ className: "mt-6" })}
              href="/dashboard/ai/settings"
            >
              前往 AI 设置
            </Link>
          ) : null}
        </div>
      ) : (
        <>
          <form
            className="border-border bg-surface mt-8 space-y-4 rounded-xl border p-5 shadow-sm sm:p-7"
            onSubmit={handleSubmit}
          >
            {error ? <InlineAlert message={error} variant="error" /> : null}
            <label className="block space-y-2" htmlFor={`${id}-prompt`}>
              <span className="text-foreground text-sm font-medium">问题</span>
              <Textarea
                disabled={isPending}
                id={`${id}-prompt`}
                maxLength={MAX_PROMPT}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="例如：冬天电动车续航下降通常有哪些原因？"
                rows={5}
                value={prompt}
              />
            </label>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0"
                />
                发送前会自动遮蔽 VIN、车牌和手机号；提问和回答不会保存。
                {state.monthRequestLimit !== null
                  ? ` 本月已用 ${state.monthRequests} / ${state.monthRequestLimit} 次。`
                  : ""}
              </p>
              <Button disabled={isPending || !prompt.trim()} type="submit">
                {isPending ? "正在回答…" : "提问"}
              </Button>
            </div>
          </form>

          {result ? (
            <section
              aria-live="polite"
              className="border-border bg-surface mt-6 rounded-xl border p-5 shadow-sm sm:p-7"
            >
              <h2 className="text-foreground font-semibold">回答</h2>
              {/* Model output is untrusted: rendered as plain text only. */}
              <p className="text-foreground mt-3 text-sm leading-6 break-words whitespace-pre-wrap">
                {result.text || "（模型没有返回内容）"}
              </p>
              <dl className="text-muted-foreground mt-5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                <div>
                  <dt className="inline">模型：</dt>
                  <dd className="inline">
                    {result.providerName} / {result.modelLabel}
                    {result.usedFallback ? "（备用模型）" : ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline">Token：</dt>
                  <dd className="inline">
                    {result.inputTokens ?? "—"} / {result.outputTokens ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="inline">费用：</dt>
                  <dd className="inline">
                    {result.cost === null
                      ? COST_LABELS[result.costStatus]
                      : `${result.cost} ${result.currency}（${COST_LABELS[result.costStatus]}）`}
                  </dd>
                </div>
                {result.redactedCount > 0 ? (
                  <div>
                    <dt className="inline">已遮蔽：</dt>
                    <dd className="inline">{result.redactedCount} 处</dd>
                  </div>
                ) : null}
              </dl>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
