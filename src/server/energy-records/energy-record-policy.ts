import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { EnergyRecordType } from "@/lib/energy-record-types";
import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

export type EnergyActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export type EnergyVehicle = {
  status: VehicleStatus;
  powertrain: VehiclePowertrain;
};

export function canCreateEnergyRecord(
  actor: EnergyActor,
  vehicle: EnergyVehicle,
  hasVehicleAccess: boolean,
  type: EnergyRecordType,
): boolean {
  return (
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    vehicle.status === "ACTIVE" &&
    (actor.role === "SUPER_ADMIN" || hasVehicleAccess) &&
    isEnergyTypeCompatibleWithPowertrain(vehicle.powertrain, type)
  );
}

export function canCorrectEnergyRecord(
  actor: EnergyActor,
  vehicle: Pick<EnergyVehicle, "status">,
): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    (vehicle.status === "ACTIVE" || vehicle.status === "ARCHIVED")
  );
}

export type ComparableEnergySnapshot = {
  occurredAt: Date;
  odometerKm: Prisma.Decimal | null;
  quantity: Prisma.Decimal | null;
  totalCost: Prisma.Decimal;
  stationName: string | null;
  locationName: string | null;
  notes: string | null;
  fuelGrade: string | null;
  isFullTank: boolean | null;
  chargingMode: "AC" | "DC" | null;
  startSoc: number | null;
  endSoc: number | null;
  durationMinutes: number | null;
  /** M10 fields; absent means the pre-M10 defaults. */
  costKind?: "ACTUAL" | "ESTIMATED";
  chargingSite?: "HOME" | "PUBLIC" | "WORKPLACE" | "OTHER" | null;
  qtyEstimated?: boolean;
  batteryKwh?: Prisma.Decimal | null;
  tariffRateId?: string | null;
};

const BUSINESS_FIELDS = [
  "occurredAt",
  "odometerKm",
  "quantity",
  "totalCost",
  "stationName",
  "locationName",
  "notes",
  "fuelGrade",
  "isFullTank",
  "chargingMode",
  "startSoc",
  "endSoc",
  "durationMinutes",
  "costKind",
  "chargingSite",
  "qtyEstimated",
  "batteryKwh",
  "tariffRateId",
] as const satisfies readonly (keyof ComparableEnergySnapshot)[];

const M10_DEFAULTS: Partial<ComparableEnergySnapshot> = {
  costKind: "ACTUAL",
  chargingSite: null,
  qtyEstimated: false,
  batteryKwh: null,
  tariffRateId: null,
};

export function calculateChangedEnergyFields(
  previous: ComparableEnergySnapshot,
  next: ComparableEnergySnapshot,
): string[] {
  return BUSINESS_FIELDS.filter((field) => {
    const previousValue = previous[field] ?? M10_DEFAULTS[field] ?? null;
    const nextValue = next[field] ?? M10_DEFAULTS[field] ?? null;

    if (
      previousValue instanceof Prisma.Decimal &&
      nextValue instanceof Prisma.Decimal
    ) {
      return !previousValue.equals(nextValue);
    }

    if (previousValue instanceof Date && nextValue instanceof Date) {
      return previousValue.getTime() !== nextValue.getTime();
    }

    return previousValue !== nextValue;
  }).sort();
}
