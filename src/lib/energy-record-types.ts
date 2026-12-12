import type { EfficiencyResult } from "@/lib/energy-efficiency";
import type { EstimateLine } from "@/lib/tariff-estimate";
import type { TariffDto } from "@/lib/tariff-types";
import type { VehiclePowertrain, VehicleStatus } from "@/lib/vehicle-types";

export type CostKindName = "ACTUAL" | "ESTIMATED";
export type ChargingSiteName = "HOME" | "PUBLIC" | "WORKPLACE" | "OTHER";

export type EnergyRecordType = "FUEL" | "CHARGING";
export type ChargingMode = "AC" | "DC";

export type EnergyVehicleDto = {
  id: string;
  name: string;
  brand: string;
  model: string;
  powertrain: VehiclePowertrain;
  status: VehicleStatus;
};

export type EnergyRecordVersionDto = {
  id: string;
  versionNumber: number;
  occurredAt: string;
  odometerKm: string | null;
  quantity: string | null;
  totalCost: string;
  unitPrice: string | null;
  stationName: string | null;
  locationName: string | null;
  notes: string | null;
  fuelGrade: string | null;
  isFullTank: boolean | null;
  chargingMode: ChargingMode | null;
  startSoc: number | null;
  endSoc: number | null;
  durationMinutes: number | null;
  /** M10 fields (always set by the queries; optional for older callers). */
  costKind?: CostKindName;
  chargingSite?: ChargingSiteName | null;
  qtyEstimated?: boolean;
  batteryKwh?: string | null;
  tariffBreakdown?: EstimateLine[];
  correctionReason: string | null;
  createdByDisplayName: string;
  createdAt: string;
};

export type EnergyRecordListItemDto = {
  id: string;
  type: EnergyRecordType;
  createdAt: string;
  createdByDisplayName: string;
  versionCount: number;
  currentVersion: EnergyRecordVersionDto;
};

export type EnergySummaryDto = {
  count: number;
  quantity: string;
  totalCost: string;
  unitPrice: string | null;
};

export type VehicleEnergyPageDto = {
  vehicle: EnergyVehicleDto;
  records: EnergyRecordListItemDto[];
  fuelSummary: EnergySummaryDto;
  chargingSummary: EnergySummaryDto;
  /** M10: consumption intervals, computed on read. */
  efficiency?: EfficiencyResult;
  /** M10: tariffs for estimating home charging. */
  tariffs?: TariffDto[];
};

export type EnergyRecordDetailDto = {
  id: string;
  type: EnergyRecordType;
  createdAt: string;
  createdByDisplayName: string;
  vehicle: EnergyVehicleDto;
  versions: EnergyRecordVersionDto[];
};
