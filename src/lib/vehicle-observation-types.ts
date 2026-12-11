import type {
  OdometerReadingStatus,
  OdometerSource,
} from "@/lib/odometer-timeline";
import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

export function canRecordFuelLevel(powertrain: VehiclePowertrain): boolean {
  return isEnergyTypeCompatibleWithPowertrain(powertrain, "FUEL");
}

export function canRecordSoc(powertrain: VehiclePowertrain): boolean {
  return isEnergyTypeCompatibleWithPowertrain(powertrain, "CHARGING");
}

export type VehicleObservationVersionDto = {
  versionNumber: number;
  observedAt: string;
  odometerKm: string | null;
  fuelLevelPercent: number | null;
  socPercent: number | null;
  rangeKm: number | null;
  isOdometerReset: boolean;
  rollbackConfirmed: boolean;
  notes: string | null;
  isVoided: boolean;
  correctionReason: string | null;
  createdAt: string;
  createdByName: string;
};

export type VehicleStatusEntryDto = {
  /** Timeline id, e.g. "observation:<id>". */
  id: string;
  source: OdometerSource;
  sourceId: string;
  /** Short label such as 手动、加油、充电、保养、维修. */
  sourceLabel: string;
  href: string | null;
  observedAt: string;
  odometerKm: string | null;
  fuelLevelPercent: number | null;
  socPercent: number | null;
  rangeKm: number | null;
  isOdometerReset: boolean;
  odometerStatus: OdometerReadingStatus | null;
  startsSegment: boolean;
  notes: string | null;
  createdByName: string;
  /** Manual observations only: all versions, newest first. */
  history: VehicleObservationVersionDto[];
};

export type VehicleLatestValueDto<T> = {
  value: T;
  observedAt: string;
  sourceLabel: string;
} | null;

export type VehicleObservationPageDto = {
  vehicle: {
    id: string;
    name: string;
    brand: string;
    model: string;
    powertrain: VehiclePowertrain;
    status: VehicleStatus;
  };
  /** Newest first. Voided manual observations are listed separately. */
  entries: VehicleStatusEntryDto[];
  voided: VehicleStatusEntryDto[];
  current: {
    odometer: (VehicleLatestValueDto<string> & { needsReview: boolean }) | null;
    soc: VehicleLatestValueDto<number>;
    fuelLevel: VehicleLatestValueDto<number>;
    range: VehicleLatestValueDto<number>;
  };
  conflictCount: number;
};

export type OdometerRollbackDetailDto = {
  previous: {
    observedAt: string;
    odometerKm: string;
    sourceLabel: string;
  } | null;
  next: { observedAt: string; odometerKm: string; sourceLabel: string } | null;
};
