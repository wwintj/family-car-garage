import type { UserRole } from "@/lib/role-labels";

export type VehiclePowertrain =
  | "GASOLINE"
  | "DIESEL"
  | "BATTERY_ELECTRIC"
  | "PLUG_IN_HYBRID"
  | "HYBRID"
  | "RANGE_EXTENDED";

export type VehicleStatus = "ACTIVE" | "ARCHIVED";

export type VehicleListItemDto = {
  id: string;
  name: string;
  brand: string;
  model: string;
  modelYear: number | null;
  licensePlate: string | null;
  powertrain: VehiclePowertrain;
  status: VehicleStatus;
  createdAt: string;
};

export type VehicleDetailDto = VehicleListItemDto & {
  vin: string | null;
  color: string | null;
  purchaseDate: string | null;
  notes: string | null;
  archivedAt: string | null;
  updatedAt: string;
};

export type VehicleAccessUserDto = {
  id: string;
  username: string;
  displayName: string;
  role: Exclude<UserRole, "SUPER_ADMIN">;
  status: "ACTIVE" | "DISABLED";
  hasAccess: boolean;
};
