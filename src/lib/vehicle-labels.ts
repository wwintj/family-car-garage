import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

const POWERTRAIN_LABELS: Record<VehiclePowertrain, string> = {
  GASOLINE: "汽油",
  DIESEL: "柴油",
  BATTERY_ELECTRIC: "纯电",
  PLUG_IN_HYBRID: "插电混动",
  HYBRID: "油电混动",
  RANGE_EXTENDED: "增程式",
};

const STATUS_LABELS: Record<VehicleStatus, string> = {
  ACTIVE: "使用中",
  ARCHIVED: "已归档",
};

export function getVehiclePowertrainLabel(
  powertrain: VehiclePowertrain,
): string {
  return POWERTRAIN_LABELS[powertrain];
}

export function getVehicleStatusLabel(status: VehicleStatus): string {
  return STATUS_LABELS[status];
}
