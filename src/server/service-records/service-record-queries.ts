import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  ServiceRecordDetailDto,
  ServiceRecordVersionDto,
  ServiceSummaryDto,
  ServiceVehicleDto,
  VehicleServicePageDto,
} from "@/lib/service-record-types";
import { getPrismaClient } from "@/server/db/prisma";
import { canViewAllVehicles } from "@/server/vehicles/vehicle-management-policy";

type QueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

const serviceVehicleSelect = {
  id: true,
  name: true,
  brand: true,
  model: true,
  status: true,
} satisfies Prisma.VehicleSelect;

// Copy only the plain vehicle fields so Prisma relations (with Decimal values)
// never reach client components through the DTO.
function mapServiceVehicle(vehicle: {
  id: string;
  name: string;
  brand: string;
  model: string;
  status: ServiceVehicleDto["status"];
}): ServiceVehicleDto {
  return {
    id: vehicle.id,
    name: vehicle.name,
    brand: vehicle.brand,
    model: vehicle.model,
    status: vehicle.status,
  };
}

const versionSelect = {
  id: true,
  versionNumber: true,
  type: true,
  occurredAt: true,
  odometerKm: true,
  title: true,
  totalCost: true,
  providerName: true,
  locationName: true,
  description: true,
  notes: true,
  correctionReason: true,
  createdAt: true,
  createdBy: {
    select: { displayName: true },
  },
} satisfies Prisma.ServiceRecordVersionSelect;

function accessWhere(actor: QueryActor) {
  return canViewAllVehicles(actor.role)
    ? {}
    : {
        accessGrants: {
          some: { userId: actor.id },
        },
      };
}

function mapVersion(
  version: Prisma.ServiceRecordVersionGetPayload<{
    select: typeof versionSelect;
  }>,
): ServiceRecordVersionDto {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    type: version.type,
    occurredAt: version.occurredAt.toISOString(),
    odometerKm: version.odometerKm?.toString() ?? null,
    title: version.title,
    totalCost: version.totalCost.toString(),
    providerName: version.providerName,
    locationName: version.locationName,
    description: version.description,
    notes: version.notes,
    correctionReason: version.correctionReason,
    createdByDisplayName: version.createdBy.displayName,
    createdAt: version.createdAt.toISOString(),
  };
}

export function summarizeServiceRecords(
  records: Array<{ currentVersion: ServiceRecordVersionDto }>,
  type?: "MAINTENANCE" | "REPAIR",
): ServiceSummaryDto {
  const matching = type
    ? records.filter((record) => record.currentVersion.type === type)
    : records;
  const totalCost = matching.reduce(
    (sum, record) => sum.plus(record.currentVersion.totalCost),
    new Prisma.Decimal(0),
  );

  return {
    count: matching.length,
    totalCost: totalCost.toFixed(2),
  };
}

export async function getVehicleServicePageForUser(
  actor: QueryActor,
  vehicleId: string,
): Promise<VehicleServicePageDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...accessWhere(actor) },
    select: {
      ...serviceVehicleSelect,
      serviceRecords: {
        select: {
          id: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
          versions: {
            select: versionSelect,
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
          _count: { select: { versions: true } },
        },
      },
    },
  });

  if (!vehicle) {
    return null;
  }

  const records = vehicle.serviceRecords
    .flatMap((record) => {
      const currentVersion = record.versions[0];

      return currentVersion
        ? [
            {
              id: record.id,
              createdAt: record.createdAt.toISOString(),
              createdByDisplayName: record.createdBy.displayName,
              versionCount: record._count.versions,
              currentVersion: mapVersion(currentVersion),
            },
          ]
        : [];
    })
    .sort(
      (left, right) =>
        Date.parse(right.currentVersion.occurredAt) -
          Date.parse(left.currentVersion.occurredAt) ||
        Date.parse(right.createdAt) - Date.parse(left.createdAt),
    );

  return {
    vehicle: mapServiceVehicle(vehicle),
    records,
    maintenanceSummary: summarizeServiceRecords(records, "MAINTENANCE"),
    repairSummary: summarizeServiceRecords(records, "REPAIR"),
    overallSummary: summarizeServiceRecords(records),
  };
}

export async function getServiceRecordForUser(
  actor: QueryActor,
  vehicleId: string,
  recordId: string,
): Promise<ServiceRecordDetailDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...accessWhere(actor) },
    select: {
      ...serviceVehicleSelect,
      serviceRecords: {
        where: { id: recordId },
        take: 1,
        select: {
          id: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
          versions: {
            select: versionSelect,
            orderBy: { versionNumber: "desc" },
          },
        },
      },
    },
  });
  const record = vehicle?.serviceRecords[0];

  if (!vehicle || !record) {
    return null;
  }

  return {
    id: record.id,
    createdAt: record.createdAt.toISOString(),
    createdByDisplayName: record.createdBy.displayName,
    vehicle: mapServiceVehicle(vehicle),
    versions: record.versions.map(mapVersion),
  };
}
