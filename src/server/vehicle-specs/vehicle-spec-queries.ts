import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { getVehicleSpecDefinition } from "@/lib/vehicle-spec-catalog";
import type {
  VehicleSpecEntryDto,
  VehicleSpecPageDto,
  VehicleSpecVersionDto,
} from "@/lib/vehicle-spec-types";
import { getPrismaClient } from "@/server/db/prisma";
import { canViewAllVehicles } from "@/server/vehicles/vehicle-management-policy";

type VehicleSpecQueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

const versionSelect = {
  versionNumber: true,
  value: true,
  unit: true,
  customLabel: true,
  source: true,
  sourceNote: true,
  confirmation: true,
  isRemoved: true,
  reason: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
} satisfies Prisma.VehicleSpecificationVersionSelect;

type VersionRow = Prisma.VehicleSpecificationVersionGetPayload<{
  select: typeof versionSelect;
}>;

function mapVersion(version: VersionRow): VehicleSpecVersionDto {
  return {
    versionNumber: version.versionNumber,
    value: version.value,
    unit: version.unit,
    customLabel: version.customLabel,
    source: version.source,
    sourceNote: version.sourceNote,
    confirmation: version.confirmation,
    isRemoved: version.isRemoved,
    reason: version.reason,
    createdAt: version.createdAt.toISOString(),
    createdByName: version.createdBy.displayName,
  };
}

export function vehicleAccessWhere(actor: VehicleSpecQueryActor) {
  return canViewAllVehicles(actor.role)
    ? {}
    : { accessGrants: { some: { userId: actor.id } } };
}

export async function getVehicleSpecPageForUser(
  actor: VehicleSpecQueryActor,
  vehicleId: string,
): Promise<VehicleSpecPageDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...vehicleAccessWhere(actor) },
    select: {
      id: true,
      name: true,
      brand: true,
      model: true,
      powertrain: true,
      status: true,
      specifications: {
        select: {
          scope: true,
          key: true,
          versions: {
            select: versionSelect,
            orderBy: { versionNumber: "desc" },
          },
        },
        orderBy: [{ scope: "asc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!vehicle) {
    return null;
  }

  const specs: VehicleSpecEntryDto[] = [];

  for (const specification of vehicle.specifications) {
    const [latest] = specification.versions;

    if (!latest) {
      continue;
    }

    const definition = getVehicleSpecDefinition(specification.key);

    specs.push({
      scope: specification.scope,
      key: specification.key,
      label: definition?.label ?? latest.customLabel ?? specification.key,
      group: definition?.group ?? "CUSTOM",
      latest: mapVersion(latest),
      history: specification.versions.map(mapVersion),
    });
  }

  return {
    vehicle: {
      id: vehicle.id,
      name: vehicle.name,
      brand: vehicle.brand,
      model: vehicle.model,
      powertrain: vehicle.powertrain,
      status: vehicle.status,
    },
    specs,
  };
}
