"use client";

import { useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import {
  dateTimeLocalToIso,
  formatDecimal,
  formatEnergyDateTime,
  isoToDateTimeLocal,
} from "@/lib/energy-record-format";
import {
  canRecordFuelLevel,
  canRecordSoc,
  type OdometerRollbackDetailDto,
  type VehicleStatusEntryDto,
} from "@/lib/vehicle-observation-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

type ObservationFormState = {
  observedAt: string;
  odometerKm: string;
  fuelLevelPercent: string;
  socPercent: string;
  rangeKm: string;
  isOdometerReset: boolean;
  notes: string;
  correctionReason: string;
};

function emptyForm(): ObservationFormState {
  return {
    observedAt: isoToDateTimeLocal(new Date().toISOString()),
    odometerKm: "",
    fuelLevelPercent: "",
    socPercent: "",
    rangeKm: "",
    isOdometerReset: false,
    notes: "",
    correctionReason: "",
  };
}

function formFromEntry(entry: VehicleStatusEntryDto): ObservationFormState {
  return {
    observedAt: isoToDateTimeLocal(entry.observedAt),
    odometerKm: entry.odometerKm ? formatDecimal(entry.odometerKm) : "",
    fuelLevelPercent: entry.fuelLevelPercent?.toString() ?? "",
    socPercent: entry.socPercent?.toString() ?? "",
    rangeKm: entry.rangeKm?.toString() ?? "",
    isOdometerReset: entry.isOdometerReset,
    notes: entry.notes ?? "",
    correctionReason: "",
  };
}

function optionalInteger(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

function readingPayload(form: ObservationFormState) {
  return {
    observedAt: dateTimeLocalToIso(form.observedAt),
    odometerKm: form.odometerKm.trim() === "" ? null : form.odometerKm.trim(),
    fuelLevelPercent: optionalInteger(form.fuelLevelPercent),
    socPercent: optionalInteger(form.socPercent),
    rangeKm: optionalInteger(form.rangeKm),
    isOdometerReset: form.isOdometerReset,
    notes: form.notes.trim() || null,
  };
}

type ApiBody = {
  message?: unknown;
  code?: unknown;
  rollback?: OdometerRollbackDetailDto | null;
};

async function readBody(response: Response): Promise<ApiBody> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null ? (body as ApiBody) : {};
  } catch {
    return {};
  }
}

function describeNeighbour(
  label: string,
  value: OdometerRollbackDetailDto["previous"],
): string | null {
  return value
    ? `${label}：${formatEnergyDateTime(value.observedAt)}（${value.sourceLabel}）${formatDecimal(value.odometerKm)} km`
    : null;
}

export function ObservationDialog({
  vehicleId,
  powertrain,
  entry,
  initialValues,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  powertrain: VehiclePowertrain;
  /** Prefill for a new reading, e.g. from an iOS Shortcut link. */
  initialValues?: Partial<
    Pick<
      ObservationFormState,
      "odometerKm" | "fuelLevelPercent" | "socPercent" | "rangeKm"
    >
  >;
  /** When set, the dialog corrects this manual observation. */
  entry?: VehicleStatusEntryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const idPrefix = useId();
  const isCorrection = entry !== undefined;
  const [form, setForm] = useState(() =>
    entry ? formFromEntry(entry) : { ...emptyForm(), ...initialValues },
  );
  const [error, setError] = useState<string | null>(null);
  const [rollback, setRollback] = useState<OdometerRollbackDetailDto | null>(
    null,
  );
  const [isPending, setIsPending] = useState(false);
  const showFuel = canRecordFuelLevel(powertrain);
  const showSoc = canRecordSoc(powertrain);
  const latestRollbackConfirmed = entry?.history[0]?.rollbackConfirmed ?? false;

  function update<K extends keyof ObservationFormState>(
    key: K,
    value: ObservationFormState[K],
  ) {
    setForm((current) => ({ ...current, [key]: value }));
    if (
      key === "odometerKm" ||
      key === "observedAt" ||
      key === "isOdometerReset"
    ) {
      setRollback(null);
    }
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!isPending) {
      onOpenChange(nextOpen);
    }
  }

  async function submit(options: {
    rollbackConfirmed: boolean;
    isOdometerReset?: boolean;
  }) {
    if (isPending) {
      return;
    }

    setError(null);
    setIsPending(true);

    const nextForm =
      options.isOdometerReset === undefined
        ? form
        : { ...form, isOdometerReset: options.isOdometerReset };
    let payload: Record<string, unknown>;

    try {
      payload = {
        ...readingPayload(nextForm),
        rollbackConfirmed: options.rollbackConfirmed,
      };
    } catch {
      setError("记录时间格式不正确");
      setIsPending(false);
      return;
    }

    if (isCorrection) {
      payload = {
        action: "correct",
        ...payload,
        correctionReason: nextForm.correctionReason,
      };
    }

    const fallback = isCorrection
      ? "读数暂时无法更正，请稍后重试"
      : "读数暂时无法保存，请稍后重试";

    try {
      const response = await fetch(
        isCorrection
          ? `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/observations/${encodeURIComponent(entry.sourceId)}`
          : `/api/vehicles/${encodeURIComponent(vehicleId)}/observations`,
        {
          method: isCorrection ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const body = await readBody(response);
      const message =
        typeof body.message === "string" && body.message.trim()
          ? body.message
          : fallback;

      if (response.status === 409 && body.code === "ODOMETER_ROLLBACK") {
        setForm(nextForm);
        setRollback(body.rollback ?? { previous: null, next: null });
        return;
      }

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success(isCorrection ? "读数已更正" : "读数已记录");
      router.refresh();
    } catch {
      setError(fallback);
    } finally {
      setIsPending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit({ rollbackConfirmed: latestRollbackConfirmed });
  }

  const formId = `${idPrefix}-observation-form`;

  return (
    <Dialog
      className="max-w-2xl"
      description={
        isCorrection
          ? "更正会追加一个新版本，原读数保留在历史中。"
          : "记录仪表上的里程、油量或电量、续航，至少填写一项。可以补录过去的读数。"
      }
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button
            disabled={isPending || rollback !== null}
            form={formId}
            type="submit"
          >
            {isPending ? "正在提交…" : isCorrection ? "保存更正" : "记录读数"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title={isCorrection ? "更正读数" : "记录读数"}
    >
      <form className="space-y-5" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        {rollback ? (
          <div
            className="border-danger/30 bg-danger-soft space-y-3 rounded-lg border px-4 py-3 text-sm"
            role="alert"
          >
            <p className="text-danger font-medium">
              这个里程和相邻读数对不上（里程倒退）。请确认情况：
            </p>
            <ul className="text-foreground list-disc space-y-1 pl-5">
              {[
                describeNeighbour("之前", rollback.previous),
                describeNeighbour("之后", rollback.next),
              ]
                .filter(Boolean)
                .map((line) => (
                  <li key={line}>{line}</li>
                ))}
            </ul>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                disabled={isPending}
                onClick={() =>
                  void submit({
                    rollbackConfirmed: false,
                    isOdometerReset: true,
                  })
                }
                variant="outline"
              >
                这是仪表更换或归零
              </Button>
              <Button
                disabled={isPending}
                onClick={() => void submit({ rollbackConfirmed: true })}
                variant="outline"
              >
                数值无误，仍然保存
              </Button>
              <Button
                disabled={isPending}
                onClick={() => setRollback(null)}
                variant="ghost"
              >
                返回修改
              </Button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <label
            className="space-y-2 sm:col-span-2"
            htmlFor={`${idPrefix}-observedAt`}
          >
            <span className="text-foreground text-sm font-medium">
              记录时间
            </span>
            <Input
              disabled={isPending}
              id={`${idPrefix}-observedAt`}
              onChange={(event) => update("observedAt", event.target.value)}
              required
              type="datetime-local"
              value={form.observedAt}
            />
          </label>
          <label className="space-y-2" htmlFor={`${idPrefix}-odometer`}>
            <span className="text-foreground text-sm font-medium">
              仪表里程（km）
            </span>
            <Input
              disabled={isPending}
              id={`${idPrefix}-odometer`}
              inputMode="decimal"
              onChange={(event) => update("odometerKm", event.target.value)}
              placeholder="例如 12345.6"
              value={form.odometerKm}
            />
          </label>
          <label className="space-y-2" htmlFor={`${idPrefix}-range`}>
            <span className="text-foreground text-sm font-medium">
              仪表续航（km）
            </span>
            <Input
              disabled={isPending}
              id={`${idPrefix}-range`}
              inputMode="numeric"
              onChange={(event) => update("rangeKm", event.target.value)}
              value={form.rangeKm}
            />
          </label>
          {showFuel ? (
            <label className="space-y-2" htmlFor={`${idPrefix}-fuel`}>
              <span className="text-foreground text-sm font-medium">
                剩余油量（%）
              </span>
              <Input
                disabled={isPending}
                id={`${idPrefix}-fuel`}
                inputMode="numeric"
                onChange={(event) =>
                  update("fuelLevelPercent", event.target.value)
                }
                value={form.fuelLevelPercent}
              />
            </label>
          ) : null}
          {showSoc ? (
            <label className="space-y-2" htmlFor={`${idPrefix}-soc`}>
              <span className="text-foreground text-sm font-medium">
                剩余电量 SOC（%）
              </span>
              <Input
                disabled={isPending}
                id={`${idPrefix}-soc`}
                inputMode="numeric"
                onChange={(event) => update("socPercent", event.target.value)}
                value={form.socPercent}
              />
            </label>
          ) : null}
          <label className="flex items-start gap-3 sm:col-span-2">
            <input
              checked={form.isOdometerReset}
              className="accent-primary mt-1 size-4"
              disabled={isPending}
              onChange={(event) =>
                update("isOdometerReset", event.target.checked)
              }
              type="checkbox"
            />
            <span className="text-sm">
              <span className="text-foreground font-medium">
                仪表更换或归零
              </span>
              <span className="text-muted-foreground block">
                勾选后从这条读数开始重新计算里程，不和之前的读数比较。
              </span>
            </span>
          </label>
          <label
            className="space-y-2 sm:col-span-2"
            htmlFor={`${idPrefix}-notes`}
          >
            <span className="text-foreground text-sm font-medium">备注</span>
            <Textarea
              disabled={isPending}
              id={`${idPrefix}-notes`}
              onChange={(event) => update("notes", event.target.value)}
              rows={2}
              value={form.notes}
            />
          </label>
          {isCorrection ? (
            <label
              className="space-y-2 sm:col-span-2"
              htmlFor={`${idPrefix}-reason`}
            >
              <span className="text-foreground text-sm font-medium">
                更正原因
              </span>
              <Textarea
                disabled={isPending}
                id={`${idPrefix}-reason`}
                onChange={(event) =>
                  update("correctionReason", event.target.value)
                }
                required
                rows={2}
                value={form.correctionReason}
              />
            </label>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}

export function VoidObservationDialog({
  vehicleId,
  entry,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  entry: VehicleStatusEntryDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const idPrefix = useId();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(
        `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/observations/${encodeURIComponent(entry.sourceId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "void", correctionReason: reason }),
        },
      );
      const body = await readBody(response);

      if (!response.ok) {
        setError(
          typeof body.message === "string"
            ? body.message
            : "读数暂时无法作废，请稍后重试",
        );
        return;
      }

      onOpenChange(false);
      toast.success("读数已作废");
      router.refresh();
    } catch {
      setError("读数暂时无法作废，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      description="作废会追加一个版本，读数不再参与里程计算，但仍保留在历史中。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button
            disabled={isPending}
            form={`${idPrefix}-void-form`}
            type="submit"
            variant="danger"
          >
            {isPending ? "正在提交…" : "确认作废"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={(nextOpen) => {
        if (!isPending) onOpenChange(nextOpen);
      }}
      open={open}
      title="作废读数"
    >
      <form
        className="space-y-4"
        id={`${idPrefix}-void-form`}
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <label className="block space-y-2" htmlFor={`${idPrefix}-void-reason`}>
          <span className="text-foreground text-sm font-medium">作废原因</span>
          <Textarea
            disabled={isPending}
            id={`${idPrefix}-void-reason`}
            onChange={(event) => setReason(event.target.value)}
            required
            rows={3}
            value={reason}
          />
        </label>
      </form>
    </Dialog>
  );
}
