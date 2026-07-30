import type { EnergyRecordType } from "@/lib/energy-record-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

const COMPATIBLE_TYPES: Record<VehiclePowertrain, EnergyRecordType[]> = {
  GASOLINE: ["FUEL"],
  DIESEL: ["FUEL"],
  HYBRID: ["FUEL"],
  BATTERY_ELECTRIC: ["CHARGING"],
  PLUG_IN_HYBRID: ["FUEL", "CHARGING"],
  RANGE_EXTENDED: ["FUEL", "CHARGING"],
};

export function isEnergyTypeCompatibleWithPowertrain(
  powertrain: VehiclePowertrain,
  type: EnergyRecordType,
): boolean {
  return COMPATIBLE_TYPES[powertrain].includes(type);
}
