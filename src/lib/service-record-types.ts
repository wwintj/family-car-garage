import type { VehicleStatus } from "@/lib/vehicle-types";

export type ServiceRecordType = "MAINTENANCE" | "REPAIR";

export type ServiceVehicleDto = {
  id: string;
  name: string;
  brand: string;
  model: string;
  status: VehicleStatus;
};

export type ServiceRecordVersionDto = {
  id: string;
  versionNumber: number;
  type: ServiceRecordType;
  occurredAt: string;
  odometerKm: string | null;
  title: string;
  totalCost: string;
  providerName: string | null;
  locationName: string | null;
  description: string | null;
  notes: string | null;
  correctionReason: string | null;
  createdByDisplayName: string;
  createdAt: string;
};

export type ServiceRecordListItemDto = {
  id: string;
  createdAt: string;
  createdByDisplayName: string;
  versionCount: number;
  currentVersion: ServiceRecordVersionDto;
};

export type ServiceSummaryDto = {
  count: number;
  totalCost: string;
};

export type VehicleServicePageDto = {
  vehicle: ServiceVehicleDto;
  records: ServiceRecordListItemDto[];
  maintenanceSummary: ServiceSummaryDto;
  repairSummary: ServiceSummaryDto;
  overallSummary: ServiceSummaryDto;
};

export type ServiceRecordDetailDto = {
  id: string;
  createdAt: string;
  createdByDisplayName: string;
  vehicle: ServiceVehicleDto;
  versions: ServiceRecordVersionDto[];
};
