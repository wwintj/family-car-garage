"use client";

import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { VinHint } from "@/components/vehicles/vin-hint";
import type { VehiclePowertrain } from "@/lib/vehicle-types";
import { getVehiclePowertrainLabel } from "@/lib/vehicle-labels";

export type VehicleFormState = {
  name: string;
  brand: string;
  model: string;
  modelYear: string;
  licensePlate: string;
  vin: string;
  powertrain: VehiclePowertrain;
  color: string;
  purchaseDate: string;
  notes: string;
};

export const EMPTY_VEHICLE_FORM: VehicleFormState = {
  name: "",
  brand: "",
  model: "",
  modelYear: "",
  licensePlate: "",
  vin: "",
  powertrain: "GASOLINE",
  color: "",
  purchaseDate: "",
  notes: "",
};

export function vehicleFormPayload(form: VehicleFormState) {
  return {
    name: form.name,
    brand: form.brand,
    model: form.model,
    modelYear: form.modelYear ? Number(form.modelYear) : null,
    licensePlate: form.licensePlate || null,
    vin: form.vin || null,
    color: form.color || null,
    purchaseDate: form.purchaseDate || null,
    notes: form.notes || null,
  };
}

function FieldLabel({
  children,
  htmlFor,
}: {
  children: React.ReactNode;
  htmlFor: string;
}) {
  return (
    <label className="text-foreground text-sm font-medium" htmlFor={htmlFor}>
      {children}
    </label>
  );
}

export function VehicleProfileFields({
  form,
  idPrefix,
  onChange,
  powertrainReadOnly = false,
}: {
  form: VehicleFormState;
  idPrefix: string;
  onChange: (form: VehicleFormState) => void;
  powertrainReadOnly?: boolean;
}) {
  function update<K extends keyof VehicleFormState>(
    field: K,
    value: VehicleFormState[K],
  ) {
    onChange({
      ...form,
      [field]: value,
    });
  }

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div className="space-y-2 sm:col-span-2">
        <FieldLabel htmlFor={`${idPrefix}-name`}>车辆名称</FieldLabel>
        <Input
          data-dialog-initial-focus
          id={`${idPrefix}-name`}
          maxLength={80}
          onChange={(event) => update("name", event.target.value)}
          required
          value={form.name}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-brand`}>品牌</FieldLabel>
        <Input
          id={`${idPrefix}-brand`}
          maxLength={80}
          onChange={(event) => update("brand", event.target.value)}
          required
          value={form.brand}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-model`}>型号</FieldLabel>
        <Input
          id={`${idPrefix}-model`}
          maxLength={100}
          onChange={(event) => update("model", event.target.value)}
          required
          value={form.model}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-model-year`}>年份</FieldLabel>
        <Input
          id={`${idPrefix}-model-year`}
          inputMode="numeric"
          max={new Date().getFullYear() + 1}
          min={1886}
          onChange={(event) => update("modelYear", event.target.value)}
          type="number"
          value={form.modelYear}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-license-plate`}>车牌</FieldLabel>
        <Input
          id={`${idPrefix}-license-plate`}
          maxLength={32}
          onChange={(event) => update("licensePlate", event.target.value)}
          value={form.licensePlate}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-vin`}>VIN</FieldLabel>
        <Input
          aria-describedby={form.vin ? `${idPrefix}-vin-hint` : undefined}
          autoCapitalize="characters"
          id={`${idPrefix}-vin`}
          maxLength={17}
          onChange={(event) => update("vin", event.target.value.toUpperCase())}
          value={form.vin}
        />
        <VinHint
          id={`${idPrefix}-vin-hint`}
          modelYear={form.modelYear ? Number(form.modelYear) : null}
          vin={form.vin}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-powertrain`}>动力类型</FieldLabel>
        {powertrainReadOnly ? (
          <p
            className="border-border bg-surface-soft text-muted-foreground rounded-lg border px-3 py-2.5 text-sm"
            id={`${idPrefix}-powertrain`}
          >
            {getVehiclePowertrainLabel(form.powertrain)}
          </p>
        ) : (
          <Select
            id={`${idPrefix}-powertrain`}
            onChange={(event) =>
              update("powertrain", event.target.value as VehiclePowertrain)
            }
            required
            value={form.powertrain}
          >
            <option value="GASOLINE">汽油</option>
            <option value="DIESEL">柴油</option>
            <option value="BATTERY_ELECTRIC">纯电</option>
            <option value="PLUG_IN_HYBRID">插电混动</option>
            <option value="HYBRID">油电混动</option>
            <option value="RANGE_EXTENDED">增程式</option>
          </Select>
        )}
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-color`}>颜色</FieldLabel>
        <Input
          id={`${idPrefix}-color`}
          maxLength={50}
          onChange={(event) => update("color", event.target.value)}
          value={form.color}
        />
      </div>
      <div className="space-y-2">
        <FieldLabel htmlFor={`${idPrefix}-purchase-date`}>购买日期</FieldLabel>
        <Input
          id={`${idPrefix}-purchase-date`}
          onChange={(event) => update("purchaseDate", event.target.value)}
          type="date"
          value={form.purchaseDate}
        />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <FieldLabel htmlFor={`${idPrefix}-notes`}>备注</FieldLabel>
        <Textarea
          id={`${idPrefix}-notes`}
          maxLength={5_000}
          onChange={(event) => update("notes", event.target.value)}
          value={form.notes}
        />
      </div>
    </div>
  );
}
