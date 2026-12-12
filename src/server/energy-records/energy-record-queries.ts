import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  EnergyRecordDetailDto,
  EnergyRecordVersionDto,
  EnergySummaryDto,
  VehicleEnergyPageDto,
} from "@/lib/energy-record-types";
import { computeEfficiency } from "@/lib/energy-efficiency";
import { buildOdometerTimeline } from "@/lib/odometer-timeline";
import { readBreakdown } from "@/lib/tariff-estimate";
import { getPrismaClient } from "@/server/db/prisma";
import { listTariffs } from "@/server/tariffs/tariff-queries";
import {
  loadVehicleReadings,
  toOdometerInputs,
} from "@/server/vehicle-observations/vehicle-observation-readings";
import { canViewAllVehicles } from "@/server/vehicles/vehicle-management-policy";

type QueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

const energyVehicleSelect = {
  id: true,
  name: true,
  brand: true,
  model: true,
  powertrain: true,
  status: true,
} satisfies Prisma.VehicleSelect;

const versionSelect = {
  id: true,
  versionNumber: true,
  occurredAt: true,
  odometerKm: true,
  quantity: true,
  totalCost: true,
  stationName: true,
  locationName: true,
  notes: true,
  fuelGrade: true,
  isFullTank: true,
  chargingMode: true,
  startSoc: true,
  endSoc: true,
  durationMinutes: true,
  costKind: true,
  chargingSite: true,
  qtyEstimated: true,
  batteryKwh: true,
  tariffBreakdown: true,
  correctionReason: true,
  createdAt: true,
  createdBy: {
    select: {
      displayName: true,
    },
  },
} satisfies Prisma.EnergyRecordVersionSelect;

function accessWhere(actor: QueryActor) {
  return canViewAllVehicles(actor.role)
    ? {}
    : {
        accessGrants: {
          some: {
            userId: actor.id,
          },
        },
      };
}

function mapVersion(
  version: Prisma.EnergyRecordVersionGetPayload<{
    select: typeof versionSelect;
  }>,
): EnergyRecordVersionDto {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    occurredAt: version.occurredAt.toISOString(),
    odometerKm: version.odometerKm?.toString() ?? null,
    quantity: version.quantity?.toString() ?? null,
    totalCost: version.totalCost.toString(),
    unitPrice:
      version.quantity === null || version.quantity.isZero()
        ? null
        : version.totalCost.dividedBy(version.quantity).toFixed(2),
    stationName: version.stationName,
    locationName: version.locationName,
    notes: version.notes,
    fuelGrade: version.fuelGrade,
    isFullTank: version.isFullTank,
    chargingMode: version.chargingMode,
    startSoc: version.startSoc,
    endSoc: version.endSoc,
    durationMinutes: version.durationMinutes,
    costKind: version.costKind,
    chargingSite: version.chargingSite,
    qtyEstimated: version.qtyEstimated,
    batteryKwh: version.batteryKwh?.toString() ?? null,
    tariffBreakdown: readBreakdown(version.tariffBreakdown),
    correctionReason: version.correctionReason,
    createdByDisplayName: version.createdBy.displayName,
    createdAt: version.createdAt.toISOString(),
  };
}

export function summarizeEnergyRecords(
  records: Array<{
    type: "FUEL" | "CHARGING";
    currentVersion: EnergyRecordVersionDto;
  }>,
  type: "FUEL" | "CHARGING",
): EnergySummaryDto {
  const matching = records.filter((record) => record.type === type);
  const quantity = matching.reduce(
    (sum, record) =>
      record.currentVersion.quantity === null
        ? sum
        : sum.plus(record.currentVersion.quantity),
    new Prisma.Decimal(0),
  );
  const totalCost = matching.reduce(
    (sum, record) => sum.plus(record.currentVersion.totalCost),
    new Prisma.Decimal(0),
  );
  const eligibleCost = matching.reduce(
    (sum, record) =>
      record.currentVersion.quantity === null
        ? sum
        : sum.plus(record.currentVersion.totalCost),
    new Prisma.Decimal(0),
  );

  return {
    count: matching.length,
    quantity: quantity.toString(),
    totalCost: totalCost.toFixed(2),
    unitPrice: quantity.isZero()
      ? null
      : eligibleCost.dividedBy(quantity).toFixed(2),
  };
}

export async function getVehicleEnergyPageForUser(
  actor: QueryActor,
  vehicleId: string,
): Promise<VehicleEnergyPageDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: {
      id: vehicleId,
      ...accessWhere(actor),
    },
    select: {
      ...energyVehicleSelect,
      energyRecords: {
        select: {
          id: true,
          type: true,
          createdAt: true,
          createdBy: {
            select: {
              displayName: true,
            },
          },
          versions: {
            select: versionSelect,
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
          _count: {
            select: {
              versions: true,
            },
          },
        },
      },
    },
  });

  if (!vehicle) {
    return null;
  }

  const records = vehicle.energyRecords
    .flatMap((record) => {
      const currentVersion = record.versions[0];

      return currentVersion
        ? [
            {
              id: record.id,
              type: record.type,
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

  const [readings, tariffs] = await Promise.all([
    loadVehicleReadings(getPrismaClient(), vehicle.id),
    listTariffs(false),
  ]);
  const resets = buildOdometerTimeline(toOdometerInputs(readings))
    .entries.filter((entry) => entry.startsSegment)
    .map((entry) => entry.observedAt);

  return {
    vehicle: {
      id: vehicle.id,
      name: vehicle.name,
      brand: vehicle.brand,
      model: vehicle.model,
      powertrain: vehicle.powertrain,
      status: vehicle.status,
    },
    records,
    fuelSummary: summarizeEnergyRecords(records, "FUEL"),
    chargingSummary: summarizeEnergyRecords(records, "CHARGING"),
    efficiency: computeEfficiency(
      vehicle.powertrain,
      records.map((record) => ({
        id: record.id,
        type: record.type,
        occurredAt: record.currentVersion.occurredAt,
        createdAt: record.createdAt,
        odometerKm: record.currentVersion.odometerKm,
        quantity: record.currentVersion.quantity,
        isFullTank: record.currentVersion.isFullTank,
        endSoc: record.currentVersion.endSoc,
        batteryKwh: record.currentVersion.batteryKwh ?? null,
        qtyEstimated: record.currentVersion.qtyEstimated ?? false,
      })),
      resets,
    ),
    tariffs,
  };
}

export async function getEnergyRecordForUser(
  actor: QueryActor,
  vehicleId: string,
  recordId: string,
): Promise<EnergyRecordDetailDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: {
      id: vehicleId,
      ...accessWhere(actor),
    },
    select: {
      ...energyVehicleSelect,
      energyRecords: {
        where: { id: recordId },
        take: 1,
        select: {
          id: true,
          type: true,
          createdAt: true,
          createdBy: {
            select: {
              displayName: true,
            },
          },
          versions: {
            select: versionSelect,
            orderBy: { versionNumber: "desc" },
          },
        },
      },
    },
  });
  const record = vehicle?.energyRecords[0];

  if (!vehicle || !record) {
    return null;
  }

  return {
    id: record.id,
    type: record.type,
    createdAt: record.createdAt.toISOString(),
    createdByDisplayName: record.createdBy.displayName,
    vehicle: {
      id: vehicle.id,
      name: vehicle.name,
      brand: vehicle.brand,
      model: vehicle.model,
      powertrain: vehicle.powertrain,
      status: vehicle.status,
    },
    versions: record.versions.map(mapVersion),
  };
}
