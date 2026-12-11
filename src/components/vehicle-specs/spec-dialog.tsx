"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import { formatEnergyDateTime } from "@/lib/energy-record-format";
import {
  VEHICLE_SPEC_CONFIRMATIONS,
  VEHICLE_SPEC_CONFIRMATION_LABELS,
  VEHICLE_SPEC_GROUP_LABELS,
  VEHICLE_SPEC_SCOPES,
  VEHICLE_SPEC_SCOPE_LABELS,
  VEHICLE_SPEC_SOURCES,
  VEHICLE_SPEC_SOURCE_LABELS,
  getVehicleSpecDefinition,
  listSpecDefinitionsForPowertrain,
  type VehicleSpecConfirmation,
  type VehicleSpecScope,
  type VehicleSpecSource,
} from "@/lib/vehicle-spec-catalog";
import type { VehicleSpecEntryDto } from "@/lib/vehicle-spec-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

const NEW_CUSTOM_KEY = "custom.new";

export type SpecDialogTarget = {
  scope: VehicleSpecScope;
  key: string | null;
  /** Label for an existing custom parameter. */
  customLabel?: string | null;
  /** Existing value in this scope, if any. */
  entry?: VehicleSpecEntryDto;
  /** Value in the other scope, used to prefill the current configuration. */
  otherScopeEntry?: VehicleSpecEntryDto;
};

type FormState = {
  scope: VehicleSpecScope;
  key: string;
  customLabel: string;
  value: string;
  unit: string;
  source: VehicleSpecSource;
  sourceNote: string;
  confirmation: VehicleSpecConfirmation;
  reason: string;
};

function initialForm(target: SpecDialogTarget): FormState {
  const latest =
    target.entry && !target.entry.latest.isRemoved ? target.entry.latest : null;
  const prefill =
    latest ??
    (target.otherScopeEntry && !target.otherScopeEntry.latest.isRemoved
      ? target.otherScopeEntry.latest
      : null);
  const key = target.key ?? "";
  const definition = getVehicleSpecDefinition(key);

  return {
    scope: target.scope,
    key,
    customLabel:
      target.customLabel ?? prefill?.customLabel ?? latest?.customLabel ?? "",
    value: prefill?.value ?? "",
    unit: prefill?.unit ?? definition?.units[0] ?? "",
    source: latest?.source ?? "MANUAL",
    sourceNote: latest?.sourceNote ?? "",
    confirmation: latest?.confirmation ?? "CONFIRMED",
    reason: "",
  };
}

async function readMessage(response: Response, fallback: string) {
  try {
    const body: unknown = await response.json();

    if (
      typeof body === "object" &&
      body !== null &&
      "message" in body &&
      typeof body.message === "string"
    ) {
      return body.message;
    }
  } catch {
    return fallback;
  }

  return fallback;
}

export function SpecDialog({
  vehicleId,
  powertrain,
  target,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  powertrain: VehiclePowertrain;
  target: SpecDialogTarget;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const idPrefix = useId();
  const [form, setForm] = useState(() => initialForm(target));
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const isNew = target.key === null;
  const isCustom = form.key.startsWith("custom.");
  const definition = getVehicleSpecDefinition(form.key);
  const existing =
    target.entry && !target.entry.latest.isRemoved ? target.entry : null;
  const definitions = listSpecDefinitionsForPowertrain(powertrain);
  const title = isNew
    ? "添加参数"
    : `${existing ? "修改" : "填写"}${VEHICLE_SPEC_SCOPE_LABELS[target.scope]}参数`;

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => {
      const next = { ...current, [key]: value };

      if (key === "key") {
        const nextDefinition = getVehicleSpecDefinition(value as string);
        next.unit = nextDefinition?.units[0] ?? "";
        next.value = "";
      }

      return next;
    });
  }

  async function send(body: Record<string, unknown>, success: string) {
    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(
        `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/specifications`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const message = await readMessage(
        response,
        "技术档案暂时无法保存，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success(success);
      router.refresh();
    } catch {
      setError("技术档案暂时无法保存，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    void send(
      {
        action: "set",
        scope: form.scope,
        key: form.key,
        value: form.value,
        unit: form.unit.trim() || null,
        customLabel: isCustom ? form.customLabel : null,
        source: form.source,
        sourceNote: form.sourceNote.trim() || null,
        confirmation: form.confirmation,
        reason: form.reason.trim() || null,
      },
      "参数已保存",
    );
  }

  function handleRemove() {
    if (isPending) {
      return;
    }

    if (!form.reason.trim()) {
      setError("删除参数时请填写原因");
      return;
    }

    void send(
      {
        action: "remove",
        scope: form.scope,
        key: form.key,
        reason: form.reason,
      },
      "参数已删除",
    );
  }

  const formId = `${idPrefix}-spec-form`;

  return (
    <Dialog
      className="max-w-2xl"
      description="每次保存都会追加一个版本，旧值保留在历史中。原厂参数和当前配置分开记录。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <div>
            {existing ? (
              <Button
                disabled={isPending}
                onClick={handleRemove}
                variant="ghost"
              >
                删除参数
              </Button>
            ) : null}
          </div>
          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <Button
              disabled={isPending}
              onClick={() => onOpenChange(false)}
              variant="outline"
            >
              取消
            </Button>
            <Button disabled={isPending} form={formId} type="submit">
              {isPending ? "正在保存…" : "保存"}
            </Button>
          </div>
        </div>
      }
      isPending={isPending}
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
      open={open}
      title={title}
    >
      <form className="space-y-5" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          {isNew ? (
            <>
              <label className="space-y-2" htmlFor={`${idPrefix}-scope`}>
                <span className="text-foreground text-sm font-medium">
                  范围
                </span>
                <Select
                  disabled={isPending}
                  id={`${idPrefix}-scope`}
                  onChange={(event) =>
                    update("scope", event.target.value as VehicleSpecScope)
                  }
                  value={form.scope}
                >
                  {VEHICLE_SPEC_SCOPES.map((scope) => (
                    <option key={scope} value={scope}>
                      {VEHICLE_SPEC_SCOPE_LABELS[scope]}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="space-y-2" htmlFor={`${idPrefix}-key`}>
                <span className="text-foreground text-sm font-medium">
                  参数
                </span>
                <Select
                  disabled={isPending}
                  id={`${idPrefix}-key`}
                  onChange={(event) => update("key", event.target.value)}
                  required
                  value={form.key}
                >
                  <option value="">请选择</option>
                  {(
                    [
                      "GENERAL",
                      "ENGINE",
                      "ELECTRIC",
                      "CHASSIS",
                      "FLUIDS",
                    ] as const
                  ).map((group) => {
                    const options = definitions.filter(
                      (item) => item.group === group,
                    );

                    return options.length > 0 ? (
                      <optgroup
                        key={group}
                        label={VEHICLE_SPEC_GROUP_LABELS[group]}
                      >
                        {options.map((item) => (
                          <option key={item.key} value={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null;
                  })}
                  <option value={NEW_CUSTOM_KEY}>自定义参数…</option>
                </Select>
              </label>
            </>
          ) : (
            <p className="text-foreground text-sm font-medium sm:col-span-2">
              {VEHICLE_SPEC_SCOPE_LABELS[form.scope]} ·{" "}
              {definition?.label ?? form.customLabel}
            </p>
          )}

          {isCustom ? (
            <label
              className="space-y-2 sm:col-span-2"
              htmlFor={`${idPrefix}-label`}
            >
              <span className="text-foreground text-sm font-medium">
                参数名称
              </span>
              <Input
                disabled={isPending || !isNew}
                id={`${idPrefix}-label`}
                maxLength={60}
                onChange={(event) => update("customLabel", event.target.value)}
                required
                value={form.customLabel}
              />
            </label>
          ) : null}

          <label className="space-y-2" htmlFor={`${idPrefix}-value`}>
            <span className="text-foreground text-sm font-medium">数值</span>
            <Input
              disabled={isPending}
              id={`${idPrefix}-value`}
              inputMode={
                definition?.valueType === "NUMBER" ? "decimal" : undefined
              }
              maxLength={500}
              onChange={(event) => update("value", event.target.value)}
              placeholder={definition?.placeholder}
              required
              type={definition?.valueType === "DATE" ? "date" : "text"}
              value={form.value}
            />
          </label>
          {definition && definition.units.length > 0 ? (
            <label className="space-y-2" htmlFor={`${idPrefix}-unit`}>
              <span className="text-foreground text-sm font-medium">单位</span>
              <Select
                disabled={isPending}
                id={`${idPrefix}-unit`}
                onChange={(event) => update("unit", event.target.value)}
                value={form.unit}
              >
                {definition.units.map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </Select>
            </label>
          ) : isCustom ? (
            <label className="space-y-2" htmlFor={`${idPrefix}-unit`}>
              <span className="text-foreground text-sm font-medium">
                单位（可选）
              </span>
              <Input
                disabled={isPending}
                id={`${idPrefix}-unit`}
                maxLength={20}
                onChange={(event) => update("unit", event.target.value)}
                value={form.unit}
              />
            </label>
          ) : null}

          <label className="space-y-2" htmlFor={`${idPrefix}-source`}>
            <span className="text-foreground text-sm font-medium">来源</span>
            <Select
              disabled={isPending}
              id={`${idPrefix}-source`}
              onChange={(event) =>
                update("source", event.target.value as VehicleSpecSource)
              }
              value={form.source}
            >
              {VEHICLE_SPEC_SOURCES.map((source) => (
                <option key={source} value={source}>
                  {VEHICLE_SPEC_SOURCE_LABELS[source]}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-2" htmlFor={`${idPrefix}-confirmation`}>
            <span className="text-foreground text-sm font-medium">
              确认状态
            </span>
            <Select
              disabled={isPending}
              id={`${idPrefix}-confirmation`}
              onChange={(event) =>
                update(
                  "confirmation",
                  event.target.value as VehicleSpecConfirmation,
                )
              }
              value={form.confirmation}
            >
              {VEHICLE_SPEC_CONFIRMATIONS.map((confirmation) => (
                <option key={confirmation} value={confirmation}>
                  {VEHICLE_SPEC_CONFIRMATION_LABELS[confirmation]}
                </option>
              ))}
            </Select>
          </label>
          <label
            className="space-y-2 sm:col-span-2"
            htmlFor={`${idPrefix}-note`}
          >
            <span className="text-foreground text-sm font-medium">
              来源说明（可选）
            </span>
            <Input
              disabled={isPending}
              id={`${idPrefix}-note`}
              maxLength={300}
              onChange={(event) => update("sourceNote", event.target.value)}
              placeholder="例如：车门铭牌、用户手册第 x 页、购车合同"
              value={form.sourceNote}
            />
          </label>
          <label
            className="space-y-2 sm:col-span-2"
            htmlFor={`${idPrefix}-reason`}
          >
            <span className="text-foreground text-sm font-medium">
              {existing ? "修改或删除原因" : "备注（可选）"}
            </span>
            <Textarea
              disabled={isPending}
              id={`${idPrefix}-reason`}
              maxLength={500}
              onChange={(event) => update("reason", event.target.value)}
              placeholder={
                form.scope === "CURRENT" ? "例如：更换 19 寸轮毂" : undefined
              }
              rows={2}
              value={form.reason}
            />
          </label>
        </div>

        {target.entry && target.entry.history.length > 0 ? (
          <details className="text-sm">
            <summary className="text-muted-foreground cursor-pointer">
              版本历史（{target.entry.history.length}）
            </summary>
            <ol className="mt-2 space-y-1.5">
              {target.entry.history.map((version) => (
                <li
                  className="text-muted-foreground"
                  key={version.versionNumber}
                >
                  Version {version.versionNumber} ·{" "}
                  {formatEnergyDateTime(version.createdAt)} ·{" "}
                  {version.createdByName} ·{" "}
                  {version.isRemoved
                    ? "已删除"
                    : `${version.value ?? ""}${version.unit ? ` ${version.unit}` : ""}`}
                  {version.reason ? ` · ${version.reason}` : ""}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </form>
    </Dialog>
  );
}
