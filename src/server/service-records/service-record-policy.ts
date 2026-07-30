import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { ServiceRecordType } from "@/lib/service-record-types";
import type { VehicleStatus } from "@/lib/vehicle-types";

export type ServiceActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export function canCreateServiceRecord(
  actor: ServiceActor,
  vehicle: { status: VehicleStatus },
  hasVehicleAccess: boolean,
): boolean {
  return (
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    vehicle.status === "ACTIVE" &&
    (actor.role === "SUPER_ADMIN" || hasVehicleAccess)
  );
}

export function canCorrectServiceRecord(
  actor: ServiceActor,
  vehicle: { status: VehicleStatus },
): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    (vehicle.status === "ACTIVE" || vehicle.status === "ARCHIVED")
  );
}

export type ComparableServiceSnapshot = {
  type: ServiceRecordType;
  occurredAt: Date;
  odometerKm: Prisma.Decimal | null;
  title: string;
  totalCost: Prisma.Decimal;
  providerName: string | null;
  locationName: string | null;
  description: string | null;
  notes: string | null;
};

const BUSINESS_FIELDS = [
  "type",
  "occurredAt",
  "odometerKm",
  "title",
  "totalCost",
  "providerName",
  "locationName",
  "description",
  "notes",
] as const satisfies readonly (keyof ComparableServiceSnapshot)[];

export function calculateChangedServiceFields(
  previous: ComparableServiceSnapshot,
  next: ComparableServiceSnapshot,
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

    if (previousValue instanceof Date && nextValue instanceof Date) {
      return previousValue.getTime() !== nextValue.getTime();
    }

    return previousValue !== nextValue;
  }).sort();
}
