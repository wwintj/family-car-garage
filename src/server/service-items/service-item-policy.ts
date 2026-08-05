import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  ServiceItemCategory,
  ServiceItemSource,
} from "@/lib/service-item-types";
import type { VehicleStatus } from "@/lib/vehicle-types";

export type ServiceItemActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export function canViewServiceItems(
  actor: Pick<ServiceItemActor, "role">,
  hasVehicleAccess: boolean,
): boolean {
  return actor.role === "SUPER_ADMIN" || hasVehicleAccess;
}

export function canCreateServiceItem(
  actor: ServiceItemActor,
  vehicle: { status: VehicleStatus },
  hasVehicleAccess: boolean,
): boolean {
  return (
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    vehicle.status === "ACTIVE" &&
    canViewServiceItems(actor, hasVehicleAccess)
  );
}

export function canCorrectServiceItem(
  actor: ServiceItemActor,
  vehicle: { status: VehicleStatus },
): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    (vehicle.status === "ACTIVE" || vehicle.status === "ARCHIVED")
  );
}

export type ComparableServiceItemSnapshot = {
  category: ServiceItemCategory;
  name: string;
  quantity: Prisma.Decimal;
  unit: string;
  totalCost: Prisma.Decimal | null;
  source: ServiceItemSource;
  brand: string | null;
  modelNumber: string | null;
  partNumber: string | null;
  supplierName: string | null;
  purchaseUrl: string | null;
  notes: string | null;
};

const BUSINESS_FIELDS = [
  "category",
  "name",
  "quantity",
  "unit",
  "totalCost",
  "source",
  "brand",
  "modelNumber",
  "partNumber",
  "supplierName",
  "purchaseUrl",
  "notes",
] as const satisfies readonly (keyof ComparableServiceItemSnapshot)[];

export function calculateChangedServiceItemFields(
  previous: ComparableServiceItemSnapshot,
  next: ComparableServiceItemSnapshot,
): string[] {
  return BUSINESS_FIELDS.filter((field) => {
    const previousValue = previous[field];
    const nextValue = next[field];

    if (
      previousValue instanceof Prisma.Decimal &&
      nextValue instanceof Prisma.Decimal
    ) {
      return !previousValue.equals(nextValue);
    }

    return previousValue !== nextValue;
  }).sort();
}
