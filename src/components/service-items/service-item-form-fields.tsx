"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CUSTOM_SERVICE_ITEM_NAME_VALUE,
  CUSTOM_SERVICE_ITEM_UNIT_VALUE,
  getServiceItemNameOptions,
  resolveServiceItemNameFormState,
  resolveServiceItemNameValue,
  resolveServiceItemUnitFormState,
  resolveServiceItemUnitValue,
  SERVICE_ITEM_UNIT_OPTIONS,
  type ServiceItemNameOption,
  type ServiceItemUnitOption,
} from "@/lib/service-item-options";
import type {
  ServiceItemCategory,
  ServiceItemSource,
  ServiceItemVersionDto,
} from "@/lib/service-item-types";

export type ServiceItemFormState = {
  category: ServiceItemCategory;
  nameOption: ServiceItemNameOption;
  customName: string;
  quantity: string;
  unitOption: ServiceItemUnitOption;
  customUnit: string;
  totalCost: string;
  source: ServiceItemSource;
  brand: string;
  modelNumber: string;
  partNumber: string;
  supplierName: string;
  purchaseUrl: string;
  notes: string;
};

export function emptyServiceItemForm(
  category: ServiceItemCategory,
): ServiceItemFormState {
  return {
    category,
    nameOption: "",
    customName: "",
    quantity: "1",
    unitOption: "",
    customUnit: "",
    totalCost: "",
    source: "UNKNOWN",
    brand: "",
    modelNumber: "",
    partNumber: "",
    supplierName: "",
    purchaseUrl: "",
    notes: "",
  };
}

export function serviceItemFormFromVersion(
  version: ServiceItemVersionDto,
): ServiceItemFormState {
  return {
    category: version.category,
    ...resolveServiceItemNameFormState(version.category, version.name),
    quantity: version.quantity,
    ...resolveServiceItemUnitFormState(version.unit),
    totalCost: version.totalCost ?? "",
    source: version.source,
    brand: version.brand ?? "",
    modelNumber: version.modelNumber ?? "",
    partNumber: version.partNumber ?? "",
    supplierName: version.supplierName ?? "",
    purchaseUrl: version.purchaseUrl ?? "",
    notes: version.notes ?? "",
  };
}

function optionalText(value: string): string | null {
  return value.trim() || null;
}

export function serviceItemPayload(form: ServiceItemFormState) {
  return {
    category: form.category,
    name: resolveServiceItemNameValue(form.nameOption, form.customName) ?? "",
    quantity: form.quantity,
    unit: resolveServiceItemUnitValue(form.unitOption, form.customUnit) ?? "",
    totalCost: form.totalCost === "" ? null : form.totalCost,
    source: form.source,
    brand: optionalText(form.brand),
    modelNumber: optionalText(form.modelNumber),
    partNumber: optionalText(form.partNumber),
    supplierName: optionalText(form.supplierName),
    purchaseUrl: optionalText(form.purchaseUrl),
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
    <div className="min-w-0 space-y-2">
      <label className="text-foreground text-sm font-medium" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
    </div>
  );
}

export function ServiceItemFormFields({
  disabled = false,
  form,
  idPrefix,
  mode,
  onChange,
}: {
  disabled?: boolean;
  form: ServiceItemFormState;
  idPrefix: string;
  mode: "create" | "correction";
  onChange: (form: ServiceItemFormState) => void;
}) {
  const nameOptions = getServiceItemNameOptions(form.category);

  function update<Key extends keyof ServiceItemFormState>(
    key: Key,
    value: ServiceItemFormState[Key],
  ) {
    onChange({ ...form, [key]: value });
  }

  function changeCategory(category: ServiceItemCategory) {
    const currentName =
      resolveServiceItemNameValue(form.nameOption, form.customName) ?? "";
    onChange({
      ...form,
      category,
      ...(currentName
        ? resolveServiceItemNameFormState(category, currentName)
        : { nameOption: "" as const, customName: "" }),
    });
  }

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {mode === "correction" ? (
        <Field htmlFor={`${idPrefix}-category`} label="分类">
          <Select
            disabled={disabled}
            id={`${idPrefix}-category`}
            onChange={(event) =>
              changeCategory(event.target.value as ServiceItemCategory)
            }
            required
            value={form.category}
          >
            <option value="PART">零件</option>
            <option value="CONSUMABLE">耗材</option>
          </Select>
        </Field>
      ) : null}

      <Field htmlFor={`${idPrefix}-name`} label="名称">
        <Select
          disabled={disabled}
          id={`${idPrefix}-name`}
          onChange={(event) => {
            const nameOption = event.target.value as ServiceItemNameOption;
            onChange({
              ...form,
              nameOption,
              customName:
                nameOption === CUSTOM_SERVICE_ITEM_NAME_VALUE
                  ? form.customName
                  : "",
            });
          }}
          required
          value={form.nameOption}
        >
          <option value="">请选择名称</option>
          {nameOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={CUSTOM_SERVICE_ITEM_NAME_VALUE}>其他</option>
        </Select>
        {form.nameOption === CUSTOM_SERVICE_ITEM_NAME_VALUE ? (
          <Input
            disabled={disabled}
            maxLength={120}
            onChange={(event) => update("customName", event.target.value)}
            placeholder="自定义名称"
            required
            value={form.customName}
          />
        ) : null}
      </Field>

      <Field htmlFor={`${idPrefix}-quantity`} label="数量">
        <Input
          disabled={disabled}
          id={`${idPrefix}-quantity`}
          inputMode="decimal"
          onChange={(event) => update("quantity", event.target.value)}
          placeholder="1"
          required
          value={form.quantity}
        />
      </Field>

      <Field htmlFor={`${idPrefix}-unit`} label="单位">
        <Select
          disabled={disabled}
          id={`${idPrefix}-unit`}
          onChange={(event) => {
            const unitOption = event.target.value as ServiceItemUnitOption;
            onChange({
              ...form,
              unitOption,
              customUnit:
                unitOption === CUSTOM_SERVICE_ITEM_UNIT_VALUE
                  ? form.customUnit
                  : "",
            });
          }}
          required
          value={form.unitOption}
        >
          <option value="">请选择单位</option>
          {SERVICE_ITEM_UNIT_OPTIONS.map((unit) => (
            <option key={unit} value={unit}>
              {unit}
            </option>
          ))}
          <option value={CUSTOM_SERVICE_ITEM_UNIT_VALUE}>其他</option>
        </Select>
        {form.unitOption === CUSTOM_SERVICE_ITEM_UNIT_VALUE ? (
          <Input
            disabled={disabled}
            maxLength={20}
            onChange={(event) => update("customUnit", event.target.value)}
            placeholder="自定义单位"
            required
            value={form.customUnit}
          />
        ) : null}
      </Field>

      <Field htmlFor={`${idPrefix}-source`} label="来源">
        <Select
          disabled={disabled}
          id={`${idPrefix}-source`}
          onChange={(event) =>
            update("source", event.target.value as ServiceItemSource)
          }
          required
          value={form.source}
        >
          <option value="UNKNOWN">未填写</option>
          <option value="SERVICE_PROVIDER">维修厂提供</option>
          <option value="SELF_PURCHASED">自行购买</option>
        </Select>
      </Field>

      <Field htmlFor={`${idPrefix}-cost`} label="总费用（选填）">
        <Input
          disabled={disabled}
          id={`${idPrefix}-cost`}
          inputMode="decimal"
          onChange={(event) => update("totalCost", event.target.value)}
          placeholder="0.00"
          value={form.totalCost}
        />
      </Field>

      {[
        ["brand", "品牌", 80],
        ["modelNumber", "型号", 80],
        ["partNumber", "零件编号", 80],
        ["supplierName", "供应商", 120],
      ].map(([key, label, maxLength]) => (
        <Field htmlFor={`${idPrefix}-${key}`} key={key} label={String(label)}>
          <Input
            disabled={disabled}
            id={`${idPrefix}-${key}`}
            maxLength={Number(maxLength)}
            onChange={(event) =>
              update(
                key as "brand" | "modelNumber" | "partNumber" | "supplierName",
                event.target.value,
              )
            }
            value={
              form[
                key as "brand" | "modelNumber" | "partNumber" | "supplierName"
              ]
            }
          />
        </Field>
      ))}

      <div className="space-y-2 sm:col-span-2">
        <label
          className="text-foreground text-sm font-medium"
          htmlFor={`${idPrefix}-url`}
        >
          购买链接
        </label>
        <Input
          disabled={disabled}
          id={`${idPrefix}-url`}
          maxLength={2048}
          onChange={(event) => update("purchaseUrl", event.target.value)}
          placeholder="https://"
          type="url"
          value={form.purchaseUrl}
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
