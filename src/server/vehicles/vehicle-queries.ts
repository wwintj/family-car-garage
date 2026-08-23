import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { isoToBusinessDateTimeLocal } from "@/lib/business-time";
import type {
  VehicleAccessUserDto,
  VehicleDetailDto,
  VehicleListItemDto,
} from "@/lib/vehicle-types";
import { getPrismaClient } from "@/server/db/prisma";

import { canViewAllVehicles } from "./vehicle-management-policy";

type VehicleQueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

const vehicleListSelect = {
  id: true,
  name: true,
  brand: true,
  model: true,
  modelYear: true,
  licensePlate: true,
  powertrain: true,
  status: true,
  createdAt: true,
} satisfies Prisma.VehicleSelect;

const vehicleDetailSelect = {
  ...vehicleListSelect,
  vin: true,
  color: true,
  purchaseDate: true,
  notes: true,
  archivedAt: true,
  updatedAt: true,
} satisfies Prisma.VehicleSelect;

function formatDateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function formatBusinessDate(value: Date): string {
  return isoToBusinessDateTimeLocal(value.toISOString()).slice(0, 10);
}

function mapVehicleListItem(
  vehicle: Prisma.VehicleGetPayload<{ select: typeof vehicleListSelect }>,
): VehicleListItemDto {
  return {
    ...vehicle,
    createdAt: formatBusinessDate(vehicle.createdAt),
  };
}

export async function listVehiclesForUser(
  actor: VehicleQueryActor,
): Promise<VehicleListItemDto[]> {
  const vehicles = await getPrismaClient().vehicle.findMany({
    where: canViewAllVehicles(actor.role)
      ? undefined
      : {
          accessGrants: {
            some: {
              userId: actor.id,
            },
          },
        },
    select: vehicleListSelect,
    orderBy: [{ status: "asc" }, { name: "asc" }],
  });

  return vehicles.map(mapVehicleListItem);
}

export async function getVehicleForUser(
  actor: VehicleQueryActor,
  vehicleId: string,
): Promise<VehicleDetailDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: {
      id: vehicleId,
      ...(canViewAllVehicles(actor.role)
        ? {}
        : {
            accessGrants: {
              some: {
                userId: actor.id,
              },
            },
          }),
    },
    select: vehicleDetailSelect,
  });

  if (!vehicle) {
    return null;
  }

  return {
    ...mapVehicleListItem(vehicle),
    vin: vehicle.vin,
    color: vehicle.color,
    purchaseDate: vehicle.purchaseDate
      ? formatDateOnly(vehicle.purchaseDate)
      : null,
    notes: vehicle.notes,
    archivedAt: vehicle.archivedAt ? vehicle.archivedAt.toISOString() : null,
    updatedAt: vehicle.updatedAt.toISOString(),
  };
}

export async function listVehicleAccessUsers(
  vehicleId: string,
): Promise<VehicleAccessUserDto[]> {
  const users = await getPrismaClient().user.findMany({
    where: {
      role: {
        not: "SUPER_ADMIN",
      },
    },
    select: {
      id: true,
      username: true,
      displayName: true,
      role: true,
      status: true,
      vehicleAccessGrants: {
        where: {
          vehicleId,
        },
        select: {
          id: true,
        },
      },
    },
    orderBy: [{ displayName: "asc" }, { username: "asc" }],
  });

  return users.map((user) => ({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role as VehicleAccessUserDto["role"],
    status: user.status,
    hasAccess: user.vehicleAccessGrants.length > 0,
  }));
}
