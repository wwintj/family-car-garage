"use client";

import { useId, useState, type FormEvent } from "react";
import { Bot, FileText, ShieldCheck, Sparkles } from "lucide-react";
import Link from "next/link";

import {
  Badge,
  Field,
  sendJsonRequest,
} from "@/components/forms/form-controls";
import { Button, buttonVariants } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AI_UNAVAILABLE_MESSAGES } from "@/lib/ai-tasks";
import type { AiAssistantStateDto } from "@/lib/ai-types";
import {
  COPILOT_QUESTION_MAX,
  type CopilotAnswerDto,
  type CopilotSourceDto,
} from "@/lib/copilot-types";

function AnswerText({
  text,
  sources,
}: {
  text: string;
  sources: CopilotSourceDto[];
}) {
  const byTag = new Map(sources.map((source) => [source.tag, source]));
  // Model output is untrusted: only plain text, plus links the server built.
  return (
    <p className="text-foreground mt-3 text-sm leading-7 break-words whitespace-pre-wrap">
      {text.split(/(\[[SR]\d{1,3}\])/).map((part, index) => {
        const source = byTag.get(part.slice(1, -1));
        if (!source) return <span key={index}>{part}</span>;
        return (
          <Link
            className="text-primary mx-0.5 align-super text-xs font-medium hover:underline"
            href={source.href}
            key={index}
            title={source.label}
          >
            {part}
          </Link>
        );
      })}
    </p>
  );
}

function SourceList({ sources }: { sources: CopilotSourceDto[] }) {
  return (
    <ul className="mt-2 space-y-1.5 text-sm">
      {sources.map((source) => (
        <li className="flex flex-wrap items-center gap-2" key={source.tag}>
          <span className="text-muted-foreground w-8 shrink-0 text-xs">
            [{source.tag}]
          </span>
          {source.kind === "DOCUMENT" ? (
            <FileText aria-hidden="true" className="text-primary size-3.5" />
          ) : null}
          <Link className="text-primary hover:underline" href={source.href}>
            {source.label}
          </Link>
          {source.trust ? <Badge>{source.trust}</Badge> : null}
        </li>
      ))}
    </ul>
  );
}

export function CopilotPage({
  state,
  vehicles,
}: {
  state: AiAssistantStateDto;
  vehicles: Array<{ id: string; name: string }>;
}) {
  const id = useId();
  const [question, setQuestion] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [result, setResult] = useState<CopilotAnswerDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending || !question.trim()) return;
    setError(null);
    setIsPending(true);
    const response = await sendJsonRequest<CopilotAnswerDto>(
      "/api/copilot",
      "POST",
      { question, vehicleId: vehicleId || null },
      "Copilot 暂时不可用，请稍后重试",
    );
    setIsPending(false);
    if (!response.ok) {
      setError(response.message);
      return;
    }
    setResult(response.data);
  }

  const uncited = result
    ? result.consulted.filter(
        (source) => !result.cited.some((cited) => cited.tag === source.tag),
      )
    : [];

  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
              AI 助手
            </h1>
            <span className="bg-primary-soft text-primary rounded-full px-2.5 py-0.5 text-xs font-medium">
              Copilot
            </span>
          </div>
          <p className="text-muted-foreground mt-2">
            可以查询你有权查看的车辆资料、保养计划、记录、费用、质保和库存，回答附带来源。AI
            只能查看，不能修改任何记录。
          </p>
        </div>
        <Link
          className={buttonVariants({ variant: "outline" })}
          href="/dashboard/ai/drafts"
        >
          <Sparkles aria-hidden="true" className="size-4" />
          AI 草稿
        </Link>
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
            <Field id={`${id}-vehicle`} label="车辆范围">
              <Select
                disabled={isPending}
                id={`${id}-vehicle`}
                onChange={(event) => setVehicleId(event.target.value)}
                value={vehicleId}
              >
                <option value="">全部可见车辆</option>
                {vehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id={`${id}-question`} label="问题">
              <Textarea
                disabled={isPending}
                id={`${id}-question`}
                maxLength={COPILOT_QUESTION_MAX}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="例如：机油多久换一次？下次保养是什么时候？今年在这辆车上花了多少钱？"
                rows={4}
                value={question}
              />
            </Field>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 size-3.5 shrink-0"
                />
                发送前遮蔽 VIN、车牌和手机号；问题和回答不保存。每次提问调用模型
                2 次
                {state.monthRequestLimit !== null
                  ? `（本月已用 ${state.monthRequests} / ${state.monthRequestLimit} 次）`
                  : ""}
                。
              </p>
              <Button disabled={isPending || !question.trim()} type="submit">
                {isPending ? "正在查询…" : "提问"}
              </Button>
            </div>
          </form>

          {result ? (
            <section
              aria-live="polite"
              className="border-border bg-surface mt-6 rounded-xl border p-5 shadow-sm sm:p-7"
            >
              <h2 className="text-foreground font-semibold">回答</h2>
              {result.insufficient ? (
                <p className="border-border bg-surface-soft text-foreground mt-3 rounded-lg border px-3 py-2 text-sm">
                  资料或记录不足以确认这个回答，请以官方手册和实际记录为准。
                </p>
              ) : null}
              <AnswerText sources={result.cited} text={result.answer} />
              {result.removedCitations > 0 ? (
                <p className="text-danger mt-2 text-xs">
                  已移除 {result.removedCitations} 个无法对应到实际来源的引用。
                </p>
              ) : null}

              {result.cited.length > 0 ? (
                <div className="mt-5">
                  <h3 className="text-foreground text-sm font-medium">
                    引用来源
                  </h3>
                  <SourceList sources={result.cited} />
                </div>
              ) : null}

              {uncited.length > 0 ? (
                <details className="mt-4">
                  <summary className="text-muted-foreground cursor-pointer text-sm">
                    查阅过但未引用（{uncited.length}）
                  </summary>
                  <SourceList sources={uncited} />
                </details>
              ) : null}

              <details className="mt-4">
                <summary className="text-muted-foreground cursor-pointer text-sm">
                  使用的工具（{result.toolsUsed.length}）
                  {result.rejectedCalls.length > 0
                    ? `，已拒绝 ${result.rejectedCalls.length} 个`
                    : ""}
                </summary>
                <ul className="text-muted-foreground mt-2 space-y-1 text-xs">
                  {result.toolsUsed.map((tool, index) => (
                    <li key={`${tool.name}-${index}`}>
                      {tool.label}（{tool.summary}）
                    </li>
                  ))}
                  {result.rejectedCalls.map((call, index) => (
                    <li className="text-danger" key={`rejected-${index}`}>
                      已拒绝：{call.name}，{call.reason}
                    </li>
                  ))}
                </ul>
              </details>

              <dl className="text-muted-foreground mt-5 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                <div>
                  <dt className="inline">模型：</dt>
                  <dd className="inline">
                    {result.modelLabel}
                    {result.usedFallback ? "（用了备用模型）" : ""}
                  </dd>
                </div>
                <div>
                  <dt className="inline">费用：</dt>
                  <dd className="inline">
                    {result.cost === null
                      ? "价格未填写，未计费用"
                      : `${result.cost} ${result.currency}（估算，2 次调用）`}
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
