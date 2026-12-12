"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  getFuelGradeOptions,
  OTHER_FUEL_GRADE,
  resolveFuelGradeFormState,
  resolveFuelGradeValue,
  type FuelGradeFormOption,
} from "@/lib/energy-record-fuel-grades";
import type {
  ChargingSiteName,
  CostKindName,
  EnergyRecordType,
  EnergyRecordVersionDto,
} from "@/lib/energy-record-types";
import {
  TARIFF_KIND_LABELS,
  estimateByBands,
  estimateByWindow,
  estimateFixed,
  pickRate,
  validateBands,
  type TariffEstimate,
} from "@/lib/tariff-estimate";
import type { TariffDto } from "@/lib/tariff-types";
import {
  dateTimeLocalToIso,
  isoToDateTimeLocal,
} from "@/lib/energy-record-format";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

export type EnergyRecordFormState = {
  occurredAt: string;
  odometerKm: string;
  quantity: string;
  totalCost: string;
  stationName: string;
  locationName: string;
  notes: string;
  fuelGradeOption: FuelGradeFormOption;
  customFuelGrade: string;
  isFullTank: "" | "true" | "false";
  chargingMode: "" | "AC" | "DC";
  startSoc: string;
  endSoc: string;
  durationMinutes: string;
  // M10 charging fields
  chargingSite: "" | ChargingSiteName;
  costKind: CostKindName;
  qtyEstimated: boolean;
  batteryKwh: string;
  estimateTariffId: string;
  estimateMode: "WINDOW" | "BANDS";
  estimateBandKwh: Record<string, string>;
};

export const CHARGING_SITE_LABELS: Record<ChargingSiteName, string> = {
  HOME: "家里",
  PUBLIC: "公共充电站",
  WORKPLACE: "单位",
  OTHER: "其他",
};

export function emptyEnergyRecordForm(): EnergyRecordFormState {
  return {
    occurredAt: isoToDateTimeLocal(new Date().toISOString()),
    odometerKm: "",
    quantity: "",
    totalCost: "",
    stationName: "",
    locationName: "",
    notes: "",
    fuelGradeOption: "",
    customFuelGrade: "",
    isFullTank: "",
    chargingMode: "",
    startSoc: "",
    endSoc: "",
    durationMinutes: "",
    chargingSite: "",
    costKind: "ACTUAL",
    qtyEstimated: false,
    batteryKwh: "",
    estimateTariffId: "",
    estimateMode: "WINDOW",
    estimateBandKwh: {},
  };
}

export function energyRecordFormFromVersion(
  version: EnergyRecordVersionDto,
  powertrain: VehiclePowertrain,
): EnergyRecordFormState {
  const fuelGrade = resolveFuelGradeFormState(powertrain, version.fuelGrade);

  return {
    occurredAt: isoToDateTimeLocal(version.occurredAt),
    odometerKm: version.odometerKm ?? "",
    quantity: version.quantity ?? "",
    totalCost: version.totalCost,
    stationName: version.stationName ?? "",
    locationName: version.locationName ?? "",
    notes: version.notes ?? "",
    ...fuelGrade,
    isFullTank:
      version.isFullTank === null ? "" : version.isFullTank ? "true" : "false",
    chargingMode: version.chargingMode ?? "",
    startSoc: version.startSoc?.toString() ?? "",
    endSoc: version.endSoc?.toString() ?? "",
    durationMinutes: version.durationMinutes?.toString() ?? "",
    chargingSite: version.chargingSite ?? "",
    costKind: version.costKind ?? "ACTUAL",
    qtyEstimated: version.qtyEstimated ?? false,
    batteryKwh: version.batteryKwh ?? "",
    estimateTariffId: "",
    estimateMode: "WINDOW",
    estimateBandKwh: {},
  };
}

/**
 * Client-side preview of the tariff estimate (the server recomputes it from
 * the same rate, so this is only what the person sees before saving).
 */
export function previewChargingEstimate(
  form: EnergyRecordFormState,
  tariffs: readonly TariffDto[],
):
  | { ok: true; estimate: TariffEstimate; rateLabel: string }
  | { ok: false; issue: string }
  | null {
  if (!form.estimateTariffId) return null;
  const tariff = tariffs.find((item) => item.id === form.estimateTariffId);
  if (!tariff) return { ok: false, issue: "电价方案不可用" };
  if (!form.occurredAt) return { ok: false, issue: "请先填写发生时间" };
  if (!/^\d+(\.\d{1,3})?$/.test(form.quantity.trim())) {
    return { ok: false, issue: "请先填写充电量（kWh）" };
  }
  const rate = pickRate(tariff.rates, form.occurredAt.slice(0, 10));
  if (!rate) return { ok: false, issue: "这一天还没有生效的电价" };
  const rateLabel = `${rate.effectiveFrom} 起 · ${TARIFF_KIND_LABELS[rate.kind]}`;
  const quantity = form.quantity.trim();
  try {
    if (rate.kind === "FIXED") {
      return {
        ok: true,
        estimate: estimateFixed(rate.fixedPrice ?? "0", quantity),
        rateLabel,
      };
    }
    const issues = validateBands(rate.bands);
    if (issues.length > 0) return { ok: false, issue: issues.join("；") };
    if (form.estimateMode === "WINDOW") {
      const minutes = Number(form.durationMinutes);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10_080) {
        return { ok: false, issue: "按充电时段估算需要填写充电时长" };
      }
      return {
        ok: true,
        estimate: estimateByWindow(
          rate.bands,
          new Date(dateTimeLocalToIso(form.occurredAt)),
          minutes,
          quantity,
        ),
        rateLabel,
      };
    }
    const result = estimateByBands(
      rate.bands,
      rate.bands.map((band) => ({
        name: band.name,
        kwh: form.estimateBandKwh[band.name]?.trim() || "0",
      })),
      quantity,
    );
    return result.ok
      ? { ok: true, estimate: result.estimate, rateLabel }
      : result;
  } catch {
    return { ok: false, issue: "电量格式不正确" };
  }
}

function optionalText(value: string): string | null {
  return value.trim() || null;
}

function optionalInteger(value: string): number | null {
  return value === "" ? null : Number(value);
}

function optionalDecimal(value: string): string | null {
  return value === "" ? null : value;
}

function optionalBoolean(value: EnergyRecordFormState["isFullTank"]) {
  return value === "" ? null : value === "true";
}

export type EnergyRecordFormMode = "create" | "correction";

export function energyRecordPayload(
  type: EnergyRecordType,
  form: EnergyRecordFormState,
  mode: EnergyRecordFormMode,
) {
  const common = {
    type,
    occurredAt:
      type === "FUEL" && mode === "create" && form.occurredAt === ""
        ? null
        : dateTimeLocalToIso(form.occurredAt),
    odometerKm:
      type === "FUEL" ? optionalDecimal(form.odometerKm) : form.odometerKm,
    quantity: type === "FUEL" ? optionalDecimal(form.quantity) : form.quantity,
    totalCost: form.totalCost,
    stationName: optionalText(form.stationName),
    locationName: optionalText(form.locationName),
    notes: optionalText(form.notes),
  };

  return type === "FUEL"
    ? {
        ...common,
        type: "FUEL" as const,
        fuelGrade: resolveFuelGradeValue(
          form.fuelGradeOption,
          form.customFuelGrade,
        ),
        isFullTank: optionalBoolean(form.isFullTank),
      }
    : {
        ...common,
        type: "CHARGING" as const,
        chargingMode: form.chargingMode || null,
        startSoc: optionalInteger(form.startSoc),
        endSoc: optionalInteger(form.endSoc),
        durationMinutes: optionalInteger(form.durationMinutes),
        chargingSite: form.chargingSite || null,
        costKind: form.estimateTariffId
          ? ("ESTIMATED" as const)
          : form.costKind,
        qtyEstimated: form.qtyEstimated,
        batteryKwh: optionalDecimal(form.batteryKwh.trim()),
        estimate: form.estimateTariffId
          ? {
              tariffId: form.estimateTariffId,
              mode: form.estimateMode,
              bandKwh:
                form.estimateMode === "BANDS"
                  ? Object.entries(form.estimateBandKwh)
                      .filter(([, kwh]) => kwh.trim() !== "")
                      .map(([name, kwh]) => ({ name, kwh: kwh.trim() }))
                  : [],
            }
          : null,
      };
}

function Field({
  children,
  label,
  htmlFor,
}: {
  children: React.ReactNode;
  label: string;
  htmlFor: string;
}) {
  return (
    <div className="space-y-2">
      <label className="text-foreground text-sm font-medium" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function EnergyRecordFormFields({
  type,
  form,
  onChange,
  idPrefix,
  mode,
  powertrain,
  disabled = false,
  tariffs = [],
}: {
  type: EnergyRecordType;
  form: EnergyRecordFormState;
  onChange: (form: EnergyRecordFormState) => void;
  idPrefix: string;
  mode: EnergyRecordFormMode;
  powertrain: VehiclePowertrain;
  disabled?: boolean;
  /** Active tariffs; when given, a charging record can be priced by tariff. */
  tariffs?: readonly TariffDto[];
}) {
  const fuelGradeOptions = getFuelGradeOptions(powertrain);
  const requiresOccurredAt = type === "CHARGING" || mode === "correction";
  const requiresQuantityFields = type === "CHARGING";

  function update<Key extends keyof EnergyRecordFormState>(
    key: Key,
    value: EnergyRecordFormState[Key],
  ) {
    const next = { ...form, [key]: value };
    // Keep the shown total in step with the tariff estimate.
    const preview = previewChargingEstimate(next, tariffs);
    onChange(
      preview?.ok ? { ...next, totalCost: preview.estimate.total } : next,
    );
  }
  const preview =
    type === "CHARGING" ? previewChargingEstimate(form, tariffs) : null;
  const estimating = type === "CHARGING" && form.estimateTariffId !== "";
  const estimateTariff = tariffs.find(
    (item) => item.id === form.estimateTariffId,
  );
  const estimateRate =
    estimateTariff && form.occurredAt
      ? pickRate(estimateTariff.rates, form.occurredAt.slice(0, 10))
      : null;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field htmlFor={`${idPrefix}-occurred-at`} label="发生时间">
        <Input
          disabled={disabled}
          id={`${idPrefix}-occurred-at`}
          onChange={(event) => update("occurredAt", event.target.value)}
          required={requiresOccurredAt}
          type="datetime-local"
          value={form.occurredAt}
        />
      </Field>
      <Field htmlFor={`${idPrefix}-odometer`} label="当前里程（km）">
        <Input
          disabled={disabled}
          id={`${idPrefix}-odometer`}
          inputMode="decimal"
          onChange={(event) => update("odometerKm", event.target.value)}
          placeholder="12345.6"
          required={requiresQuantityFields}
          value={form.odometerKm}
        />
      </Field>
      <Field
        htmlFor={`${idPrefix}-quantity`}
        label={type === "FUEL" ? "加油量（L）" : "充电量（kWh）"}
      >
        <Input
          disabled={disabled}
          id={`${idPrefix}-quantity`}
          inputMode="decimal"
          onChange={(event) => update("quantity", event.target.value)}
          placeholder={type === "FUEL" ? "45.320" : "52.600"}
          required={requiresQuantityFields}
          value={form.quantity}
        />
      </Field>
      <Field htmlFor={`${idPrefix}-total-cost`} label="总费用（人民币）">
        <Input
          disabled={disabled}
          id={`${idPrefix}-total-cost`}
          inputMode="decimal"
          onChange={(event) => update("totalCost", event.target.value)}
          placeholder="0.00"
          readOnly={estimating}
          required
          value={form.totalCost}
        />
      </Field>

      {type === "FUEL" ? (
        <>
          <Field htmlFor={`${idPrefix}-fuel-grade`} label="油品标号">
            <Select
              disabled={disabled}
              id={`${idPrefix}-fuel-grade`}
              onChange={(event) => {
                const fuelGradeOption = event.target
                  .value as FuelGradeFormOption;
                onChange({
                  ...form,
                  fuelGradeOption,
                  customFuelGrade:
                    fuelGradeOption === OTHER_FUEL_GRADE
                      ? form.customFuelGrade
                      : "",
                });
              }}
              value={form.fuelGradeOption}
            >
              <option value="">未填写</option>
              {fuelGradeOptions.map((fuelGrade) => (
                <option key={fuelGrade} value={fuelGrade}>
                  {fuelGrade}
                </option>
              ))}
              <option value={OTHER_FUEL_GRADE}>其他</option>
            </Select>
            {form.fuelGradeOption === OTHER_FUEL_GRADE ? (
              <div className="space-y-2">
                <label
                  className="text-foreground text-sm font-medium"
                  htmlFor={`${idPrefix}-custom-fuel-grade`}
                >
                  自定义油品标号
                </label>
                <Input
                  disabled={disabled}
                  id={`${idPrefix}-custom-fuel-grade`}
                  maxLength={30}
                  onChange={(event) =>
                    update("customFuelGrade", event.target.value)
                  }
                  required
                  value={form.customFuelGrade}
                />
              </div>
            ) : null}
          </Field>
          <Field htmlFor={`${idPrefix}-full-tank`} label="是否加满">
            <Select
              disabled={disabled}
              id={`${idPrefix}-full-tank`}
              onChange={(event) =>
                update(
                  "isFullTank",
                  event.target.value as EnergyRecordFormState["isFullTank"],
                )
              }
              value={form.isFullTank}
            >
              <option value="">未填写</option>
              <option value="true">是</option>
              <option value="false">否</option>
            </Select>
          </Field>
        </>
      ) : (
        <>
          <Field htmlFor={`${idPrefix}-charging-mode`} label="充电方式">
            <Select
              disabled={disabled}
              id={`${idPrefix}-charging-mode`}
              onChange={(event) =>
                update(
                  "chargingMode",
                  event.target.value as EnergyRecordFormState["chargingMode"],
                )
              }
              value={form.chargingMode}
            >
              <option value="">未填写</option>
              <option value="AC">交流</option>
              <option value="DC">直流</option>
            </Select>
          </Field>
          <Field htmlFor={`${idPrefix}-duration`} label="充电时长（分钟）">
            <Input
              disabled={disabled}
              id={`${idPrefix}-duration`}
              inputMode="numeric"
              max={10080}
              min={1}
              onChange={(event) =>
                update("durationMinutes", event.target.value)
              }
              type="number"
              value={form.durationMinutes}
            />
          </Field>
          <Field htmlFor={`${idPrefix}-start-soc`} label="起始电量（%）">
            <Input
              disabled={disabled}
              id={`${idPrefix}-start-soc`}
              inputMode="numeric"
              max={100}
              min={0}
              onChange={(event) => update("startSoc", event.target.value)}
              type="number"
              value={form.startSoc}
            />
          </Field>
          <Field htmlFor={`${idPrefix}-end-soc`} label="结束电量（%）">
            <Input
              disabled={disabled}
              id={`${idPrefix}-end-soc`}
              inputMode="numeric"
              max={100}
              min={0}
              onChange={(event) => update("endSoc", event.target.value)}
              type="number"
              value={form.endSoc}
            />
          </Field>
          <Field htmlFor={`${idPrefix}-site`} label="充电地点类型">
            <Select
              disabled={disabled}
              id={`${idPrefix}-site`}
              onChange={(event) =>
                update(
                  "chargingSite",
                  event.target.value as EnergyRecordFormState["chargingSite"],
                )
              }
              value={form.chargingSite}
            >
              <option value="">未填写</option>
              {(Object.keys(CHARGING_SITE_LABELS) as ChargingSiteName[]).map(
                (site) => (
                  <option key={site} value={site}>
                    {CHARGING_SITE_LABELS[site]}
                  </option>
                ),
              )}
            </Select>
          </Field>
          <Field htmlFor={`${idPrefix}-cost-kind`} label="费用来源">
            <Select
              disabled={disabled || estimating}
              id={`${idPrefix}-cost-kind`}
              onChange={(event) =>
                update("costKind", event.target.value as CostKindName)
              }
              value={estimating ? "ESTIMATED" : form.costKind}
            >
              <option value="ACTUAL">实际支付（账单、App 扣费）</option>
              <option value="ESTIMATED">估算（没有单独账单）</option>
            </Select>
          </Field>
          <Field
            htmlFor={`${idPrefix}-battery-kwh`}
            label="电池得到的电量（kWh，可选）"
          >
            <Input
              disabled={disabled}
              id={`${idPrefix}-battery-kwh`}
              inputMode="decimal"
              onChange={(event) => update("batteryKwh", event.target.value)}
              placeholder="车机显示的充入电量"
              value={form.batteryKwh}
            />
          </Field>
          <div className="flex items-end">
            <label className="text-foreground flex items-center gap-2 text-sm">
              <input
                checked={form.qtyEstimated}
                className="size-4"
                disabled={disabled}
                onChange={(event) =>
                  update("qtyEstimated", event.target.checked)
                }
                type="checkbox"
              />
              充电量是估计的（不是桩或账单上的读数）
            </label>
          </div>
          {mode === "create" && tariffs.length > 0 ? (
            <fieldset className="border-border space-y-3 rounded-lg border p-4 sm:col-span-2">
              <legend className="text-foreground px-1 text-sm font-medium">
                按电价估算费用（家充没有账单时用）
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field htmlFor={`${idPrefix}-tariff`} label="电价方案">
                  <Select
                    disabled={disabled}
                    id={`${idPrefix}-tariff`}
                    onChange={(event) =>
                      update("estimateTariffId", event.target.value)
                    }
                    value={form.estimateTariffId}
                  >
                    <option value="">不估算，手填费用</option>
                    {tariffs.map((tariff) => (
                      <option key={tariff.id} value={tariff.id}>
                        {tariff.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                {estimateRate?.kind === "TIME_OF_USE" ? (
                  <Field
                    htmlFor={`${idPrefix}-est-mode`}
                    label="峰谷电量怎么分"
                  >
                    <Select
                      disabled={disabled}
                      id={`${idPrefix}-est-mode`}
                      onChange={(event) =>
                        update(
                          "estimateMode",
                          event.target.value as "WINDOW" | "BANDS",
                        )
                      }
                      value={form.estimateMode}
                    >
                      <option value="WINDOW">
                        按充电时段（发生时间为开始，按时长匀速）
                      </option>
                      <option value="BANDS">我自己填各时段电量</option>
                    </Select>
                  </Field>
                ) : null}
              </div>
              {estimateRate?.kind === "TIME_OF_USE" &&
              form.estimateMode === "BANDS" ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  {estimateRate.bands.map((band) => (
                    <Field
                      htmlFor={`${idPrefix}-band-${band.name}`}
                      key={band.name}
                      label={`${band.name}（kWh）`}
                    >
                      <Input
                        disabled={disabled}
                        id={`${idPrefix}-band-${band.name}`}
                        inputMode="decimal"
                        onChange={(event) =>
                          update("estimateBandKwh", {
                            ...form.estimateBandKwh,
                            [band.name]: event.target.value,
                          })
                        }
                        value={form.estimateBandKwh[band.name] ?? ""}
                      />
                    </Field>
                  ))}
                </div>
              ) : null}
              {preview?.ok ? (
                <div className="text-sm">
                  <p className="text-muted-foreground">
                    适用电价：{preview.rateLabel}
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {preview.estimate.lines.map((line) => (
                      <li className="tabular-nums" key={line.name}>
                        {line.name}：{line.kwh} kWh × {line.price} 元 ={" "}
                        {line.cost} 元
                      </li>
                    ))}
                  </ul>
                  <p className="text-foreground mt-1 font-medium">
                    估算合计 {preview.estimate.total}{" "}
                    元（保存时服务器按同一电价重算）
                  </p>
                </div>
              ) : preview ? (
                <p className="text-danger text-sm" role="alert">
                  {preview.issue}
                </p>
              ) : null}
            </fieldset>
          ) : null}
        </>
      )}

      <Field
        htmlFor={`${idPrefix}-station`}
        label={type === "FUEL" ? "加油站" : "充电站或运营商"}
      >
        <Input
          disabled={disabled}
          id={`${idPrefix}-station`}
          maxLength={120}
          onChange={(event) => update("stationName", event.target.value)}
          value={form.stationName}
        />
      </Field>
      <Field htmlFor={`${idPrefix}-location`} label="地点">
        <Input
          disabled={disabled}
          id={`${idPrefix}-location`}
          maxLength={160}
          onChange={(event) => update("locationName", event.target.value)}
          value={form.locationName}
        />
      </Field>
      <div className="space-y-2 sm:col-span-2">
        <label
          className="text-foreground text-sm font-medium"
          htmlFor={`${idPrefix}-notes`}
        >
          备注
        </label>
        <Textarea
          disabled={disabled}
          id={`${idPrefix}-notes`}
          maxLength={2000}
          onChange={(event) => update("notes", event.target.value)}
          value={form.notes}
        />
      </div>
    </div>
  );
}
