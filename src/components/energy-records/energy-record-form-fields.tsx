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
  EnergyRecordType,
  EnergyRecordVersionDto,
} from "@/lib/energy-record-types";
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
  };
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
}: {
  type: EnergyRecordType;
  form: EnergyRecordFormState;
  onChange: (form: EnergyRecordFormState) => void;
  idPrefix: string;
  mode: EnergyRecordFormMode;
  powertrain: VehiclePowertrain;
  disabled?: boolean;
}) {
  const fuelGradeOptions = getFuelGradeOptions(powertrain);
  const requiresOccurredAt = type === "CHARGING" || mode === "correction";
  const requiresQuantityFields = type === "CHARGING";

  function update<Key extends keyof EnergyRecordFormState>(
    key: Key,
    value: EnergyRecordFormState[Key],
  ) {
    onChange({ ...form, [key]: value });
  }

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
