import type { ChargingMode, EnergyRecordType } from "@/lib/energy-record-types";

const TYPE_LABELS: Record<EnergyRecordType, string> = {
  FUEL: "加油",
  CHARGING: "充电",
};

const CHARGING_MODE_LABELS: Record<ChargingMode, string> = {
  AC: "交流",
  DC: "直流",
};

export function getEnergyRecordTypeLabel(type: EnergyRecordType): string {
  return TYPE_LABELS[type];
}

export function getChargingModeLabel(mode: ChargingMode): string {
  return CHARGING_MODE_LABELS[mode];
}
