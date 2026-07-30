"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_SERVICE_ITEM_VALUE,
  getServiceItemOptions,
  resolveServiceItemFormState,
  resolveServiceItemValue,
  type ServiceItemOption,
} from "@/lib/service-record-items";
import {
  dateTimeLocalToIso,
  isoToDateTimeLocal,
} from "@/lib/service-record-format";
import type {
  ServiceRecordType,
  ServiceRecordVersionDto,
} from "@/lib/service-record-types";

export type ServiceRecordFormState = {
  type: ServiceRecordType;
  occurredAt: string;
  odometerKm: string;
  itemOption: ServiceItemOption;
  customItemTitle: string;
  totalCost: string;
  providerName: string;
  locationName: string;
  description: string;
  notes: string;
};

export function emptyServiceRecordForm(
  type: ServiceRecordType,
): ServiceRecordFormState {
  return {
    type,
    occurredAt: isoToDateTimeLocal(new Date().toISOString()),
    odometerKm: "",
    itemOption: "",
    customItemTitle: "",
    totalCost: "",
    providerName: "",
    locationName: "",
    description: "",
    notes: "",
  };
}

export function serviceRecordFormFromVersion(
  version: ServiceRecordVersionDto,
): ServiceRecordFormState {
  return {
    type: version.type,
    occurredAt: isoToDateTimeLocal(version.occurredAt),
    odometerKm: version.odometerKm ?? "",
    ...resolveServiceItemFormState(version.type, version.title),
    totalCost: version.totalCost,
    providerName: version.providerName ?? "",
    locationName: version.locationName ?? "",
    description: version.description ?? "",
    notes: version.notes ?? "",
  };
}

function optionalText(value: string): string | null {
  return value.trim() || null;
}

export function serviceRecordPayload(
  form: ServiceRecordFormState,
  mode: "create" | "correction",
) {
  return {
    type: form.type,
    occurredAt:
      mode === "create" && form.occurredAt === ""
        ? null
        : dateTimeLocalToIso(form.occurredAt),
    odometerKm: form.odometerKm === "" ? null : form.odometerKm,
    title: resolveServiceItemValue(form.itemOption, form.customItemTitle) ?? "",
    totalCost: form.totalCost,
    providerName: optionalText(form.providerName),
    locationName: optionalText(form.locationName),
    description: optionalText(form.description),
    notes: optionalText(form.notes),
  };
}

function Field({
  children,
  htmlFor,
  label,
}: {
  children: React.ReactNode;
  htmlFor: string;
  label: string;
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

export function ServiceRecordFormFields({
  disabled = false,
  form,
  idPrefix,
  mode,
  onChange,
}: {
  disabled?: boolean;
  form: ServiceRecordFormState;
  idPrefix: string;
  mode: "create" | "correction";
  onChange: (form: ServiceRecordFormState) => void;
}) {
  const itemOptions = getServiceItemOptions(form.type);

  function update<Key extends keyof ServiceRecordFormState>(
    key: Key,
    value: ServiceRecordFormState[Key],
  ) {
    onChange({ ...form, [key]: value });
  }

  function changeType(type: ServiceRecordType) {
    const currentTitle =
      resolveServiceItemValue(form.itemOption, form.customItemTitle) ?? "";
    onChange({
      ...form,
      type,
      ...(currentTitle
        ? resolveServiceItemFormState(type, currentTitle)
        : { itemOption: "" as const, customItemTitle: "" }),
    });
  }

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {mode === "correction" ? (
        <Field htmlFor={`${idPrefix}-type`} label="类型">
          <Select
            disabled={disabled}
            id={`${idPrefix}-type`}
            onChange={(event) =>
              changeType(event.target.value as ServiceRecordType)
            }
            required
            value={form.type}
          >
            <option value="MAINTENANCE">保养</option>
            <option value="REPAIR">维修</option>
          </Select>
        </Field>
      ) : null}

      <Field htmlFor={`${idPrefix}-item`} label="项目名称">
        <Select
          disabled={disabled}
          id={`${idPrefix}-item`}
          onChange={(event) => {
            const itemOption = event.target.value as ServiceItemOption;
            onChange({
              ...form,
              itemOption,
              customItemTitle:
                itemOption === CUSTOM_SERVICE_ITEM_VALUE
                  ? form.customItemTitle
                  : "",
            });
          }}
          required
          value={form.itemOption}
        >
          <option value="">请选择项目</option>
          {itemOptions.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
          <option value={CUSTOM_SERVICE_ITEM_VALUE}>其他</option>
        </Select>
        {form.itemOption === CUSTOM_SERVICE_ITEM_VALUE ? (
          <div className="space-y-2">
            <label
              className="text-foreground text-sm font-medium"
              htmlFor={`${idPrefix}-custom-item`}
            >
              自定义项目名称
            </label>
            <Input
              disabled={disabled}
              id={`${idPrefix}-custom-item`}
              maxLength={120}
              onChange={(event) =>
                update("customItemTitle", event.target.value)
              }
              required
              value={form.customItemTitle}
            />
          </div>
        ) : null}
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

      <Field htmlFor={`${idPrefix}-occurred-at`} label="发生时间">
        <Input
          disabled={disabled}
          id={`${idPrefix}-occurred-at`}
          onChange={(event) => update("occurredAt", event.target.value)}
          required={mode === "correction"}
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
          value={form.odometerKm}
        />
      </Field>

      <Field htmlFor={`${idPrefix}-provider`} label="服务商或维修厂">
        <Input
          disabled={disabled}
          id={`${idPrefix}-provider`}
          maxLength={120}
          onChange={(event) => update("providerName", event.target.value)}
          value={form.providerName}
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
          htmlFor={`${idPrefix}-description`}
        >
          维修/保养详情
        </label>
        <Textarea
          disabled={disabled}
          id={`${idPrefix}-description`}
          maxLength={5000}
          onChange={(event) => update("description", event.target.value)}
          value={form.description}
        />
      </div>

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
