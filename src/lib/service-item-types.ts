import type { VehicleStatus } from "@/lib/vehicle-types";

export type ServiceItemCategory = "PART" | "CONSUMABLE";
export type ServiceItemSource =
  "SERVICE_PROVIDER" | "SELF_PURCHASED" | "UNKNOWN";

export type ServiceItemVersionDto = {
  id: string;
  versionNumber: number;
  category: ServiceItemCategory;
  name: string;
  quantity: string;
  unit: string;
  totalCost: string | null;
  source: ServiceItemSource;
  brand: string | null;
  modelNumber: string | null;
  partNumber: string | null;
  supplierName: string | null;
  purchaseUrl: string | null;
  notes: string | null;
  correctionReason: string | null;
  createdByDisplayName: string;
  createdAt: string;
};

export type ServiceItemListItemDto = {
  id: string;
  createdAt: string;
  createdByDisplayName: string;
  versionCount: number;
  currentVersion: ServiceItemVersionDto;
};

export type ServiceItemSummaryDto = {
  count: number;
  totalCost: string | null;
};

export type ServiceItemSectionDto = {
  items: ServiceItemListItemDto[];
  summary: ServiceItemSummaryDto;
};

export type ServiceItemDetailDto = {
  id: string;
  createdAt: string;
  createdByDisplayName: string;
  vehicle: {
    id: string;
    name: string;
    brand: string;
    model: string;
    status: VehicleStatus;
  };
  serviceRecord: {
    id: string;
    title: string;
  };
  versions: ServiceItemVersionDto[];
};
