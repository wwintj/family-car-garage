import type {
  VehicleSpecConfirmation,
  VehicleSpecGroup,
  VehicleSpecScope,
  VehicleSpecSource,
} from "@/lib/vehicle-spec-catalog";
import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

export type VehicleSpecVersionDto = {
  versionNumber: number;
  value: string | null;
  unit: string | null;
  customLabel: string | null;
  source: VehicleSpecSource;
  sourceNote: string | null;
  confirmation: VehicleSpecConfirmation;
  isRemoved: boolean;
  reason: string | null;
  createdAt: string;
  createdByName: string;
};

export type VehicleSpecEntryDto = {
  scope: VehicleSpecScope;
  key: string;
  label: string;
  group: VehicleSpecGroup;
  latest: VehicleSpecVersionDto;
  /** All versions, newest first. */
  history: VehicleSpecVersionDto[];
};

export type VehicleSpecVehicleDto = {
  id: string;
  name: string;
  brand: string;
  model: string;
  powertrain: VehiclePowertrain;
  status: VehicleStatus;
};

export type VehicleSpecPageDto = {
  vehicle: VehicleSpecVehicleDto;
  specs: VehicleSpecEntryDto[];
};
