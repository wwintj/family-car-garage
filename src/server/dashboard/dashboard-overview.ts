import "server-only";

import { Prisma } from "@/generated/prisma/client";
import {
  getDashboardPeriod,
  isWithinDashboardPeriod,
  type DashboardRange,
} from "@/lib/dashboard-range";
import { formatDecimal } from "@/lib/energy-record-format";
import type { UserRole } from "@/lib/role-labels";
import type { VehicleStatus } from "@/lib/vehicle-types";
import { getPrismaClient } from "@/server/db/prisma";
import { canViewAllVehicles } from "@/server/vehicles/vehicle-management-policy";

type DashboardActor = {
  id: string;
  role: UserRole;
};

type DashboardVehicleRow = {
  id: string;
  name: string;
  status: VehicleStatus;
};

type DashboardEnergyRow = {
  id: string;
  vehicleId: string;
  type: "FUEL" | "CHARGING";
  createdAt: Date;
  versions: Array<{
    occurredAt: Date;
    quantity: Prisma.Decimal | null;
    totalCost: Prisma.Decimal | null;
  }>;
};

type DashboardServiceRow = {
  id: string;
  vehicleId: string;
  createdAt: Date;
  versions: Array<{
    type: "MAINTENANCE" | "REPAIR";
    occurredAt: Date;
    title: string;
    totalCost: Prisma.Decimal;
  }>;
};

export type DashboardOverview = {
  range: DashboardRange;
  periodLabel: string;
  vehicles: {
    total: number;
    active: number;
    archived: number;
  };
  expenses: {
    fuel: string;
    charging: string;
    energyTotal: string;
    maintenance: string;
    repair: string;
    serviceTotal: string;
    grandTotal: string;
  };
  recordCounts: {
    fuel: number;
    charging: number;
    maintenance: number;
    repair: number;
  };
  vehicleSummaries: Array<{
    vehicleId: string;
    displayName: string;
    status: VehicleStatus;
    energyTotal: string;
    serviceTotal: string;
    grandTotal: string;
  }>;
  recentEnergyRecords: Array<{
    recordId: string;
    vehicleId: string;
    vehicleDisplayName: string;
    vehicleStatus: VehicleStatus;
    type: "FUEL" | "CHARGING";
    occurredAt: string;
    quantityText: string | null;
    totalCost: string | null;
    href: string;
  }>;
  recentServiceRecords: Array<{
    recordId: string;
    vehicleId: string;
    vehicleDisplayName: string;
    vehicleStatus: VehicleStatus;
    type: "MAINTENANCE" | "REPAIR";
    title: string;
    occurredAt: string;
    totalCost: string;
    href: string;
  }>;
};

function vehicleVisibilityWhere(actor: DashboardActor) {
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

function compareRecentRecords(
  left: { recordId: string; createdAt: Date; occurredAt: Date },
  right: { recordId: string; createdAt: Date; occurredAt: Date },
) {
  return (
    right.occurredAt.getTime() - left.occurredAt.getTime() ||
    right.createdAt.getTime() - left.createdAt.getTime() ||
    left.recordId.localeCompare(right.recordId)
  );
}

export function buildDashboardOverview(
  vehicles: DashboardVehicleRow[],
  energyRecords: DashboardEnergyRow[],
  serviceRecords: DashboardServiceRow[],
  range: DashboardRange,
  now = new Date(),
): DashboardOverview {
  const period = getDashboardPeriod(range, now);
  const vehicleById = new Map(vehicles.map((vehicle) => [vehicle.id, vehicle]));
  const zero = () => new Prisma.Decimal(0);
  const vehicleTotals = new Map(
    vehicles.map((vehicle) => [
      vehicle.id,
      { energy: zero(), service: zero() },
    ]),
  );
  const expenses = {
    fuel: zero(),
    charging: zero(),
    maintenance: zero(),
    repair: zero(),
  };
  const recordCounts = {
    fuel: 0,
    charging: 0,
    maintenance: 0,
    repair: 0,
  };

  const currentEnergyRecords = energyRecords.flatMap((record) => {
    const version = record.versions[0];
    const vehicle = vehicleById.get(record.vehicleId);

    if (
      !version ||
      !vehicle ||
      !isWithinDashboardPeriod(version.occurredAt, period)
    ) {
      return [];
    }

    const cost = version.totalCost;
    const summary = vehicleTotals.get(record.vehicleId);

    if (record.type === "FUEL") {
      recordCounts.fuel += 1;
      if (cost !== null) expenses.fuel = expenses.fuel.plus(cost);
    } else {
      recordCounts.charging += 1;
      if (cost !== null) expenses.charging = expenses.charging.plus(cost);
    }

    if (cost !== null && summary) {
      summary.energy = summary.energy.plus(cost);
    }

    return [{ record, version, vehicle }];
  });

  const currentServiceRecords = serviceRecords.flatMap((record) => {
    const version = record.versions[0];
    const vehicle = vehicleById.get(record.vehicleId);

    if (
      !version ||
      !vehicle ||
      !isWithinDashboardPeriod(version.occurredAt, period)
    ) {
      return [];
    }

    const summary = vehicleTotals.get(record.vehicleId);

    if (version.type === "MAINTENANCE") {
      recordCounts.maintenance += 1;
      expenses.maintenance = expenses.maintenance.plus(version.totalCost);
    } else {
      recordCounts.repair += 1;
      expenses.repair = expenses.repair.plus(version.totalCost);
    }

    if (summary) {
      summary.service = summary.service.plus(version.totalCost);
    }

    return [{ record, version, vehicle }];
  });

  const energyTotal = expenses.fuel.plus(expenses.charging);
  const serviceTotal = expenses.maintenance.plus(expenses.repair);

  return {
    range,
    periodLabel: period.label,
    vehicles: {
      total: vehicles.length,
      active: vehicles.filter((vehicle) => vehicle.status === "ACTIVE").length,
      archived: vehicles.filter((vehicle) => vehicle.status === "ARCHIVED")
        .length,
    },
    expenses: {
      fuel: expenses.fuel.toFixed(2),
      charging: expenses.charging.toFixed(2),
      energyTotal: energyTotal.toFixed(2),
      maintenance: expenses.maintenance.toFixed(2),
      repair: expenses.repair.toFixed(2),
      serviceTotal: serviceTotal.toFixed(2),
      grandTotal: energyTotal.plus(serviceTotal).toFixed(2),
    },
    recordCounts,
    vehicleSummaries: vehicles
      .map((vehicle) => {
        const totals = vehicleTotals.get(vehicle.id) ?? {
          energy: zero(),
          service: zero(),
        };

        return {
          vehicleId: vehicle.id,
          displayName: vehicle.name,
          status: vehicle.status,
          energyTotal: totals.energy.toFixed(2),
          serviceTotal: totals.service.toFixed(2),
          grandTotal: totals.energy.plus(totals.service).toFixed(2),
          sortTotal: totals.energy.plus(totals.service),
        };
      })
      .sort(
        (left, right) =>
          right.sortTotal.comparedTo(left.sortTotal) ||
          left.displayName.localeCompare(right.displayName, "zh-CN") ||
          left.vehicleId.localeCompare(right.vehicleId),
      )
      .map((summary) => ({
        vehicleId: summary.vehicleId,
        displayName: summary.displayName,
        status: summary.status,
        energyTotal: summary.energyTotal,
        serviceTotal: summary.serviceTotal,
        grandTotal: summary.grandTotal,
      })),
    recentEnergyRecords: currentEnergyRecords
      .map(({ record, version, vehicle }) => ({
        recordId: record.id,
        vehicleId: record.vehicleId,
        vehicleDisplayName: vehicle.name,
        vehicleStatus: vehicle.status,
        type: record.type,
        occurredAt: version.occurredAt,
        createdAt: record.createdAt,
        quantityText:
          version.quantity === null
            ? null
            : `${formatDecimal(version.quantity.toString())} ${
                record.type === "FUEL" ? "L" : "kWh"
              }`,
        totalCost: version.totalCost?.toFixed(2) ?? null,
        href: `/dashboard/vehicles/${record.vehicleId}/energy/${record.id}`,
      }))
      .sort(compareRecentRecords)
      .slice(0, 5)
      .map((record) => ({
        recordId: record.recordId,
        vehicleId: record.vehicleId,
        vehicleDisplayName: record.vehicleDisplayName,
        vehicleStatus: record.vehicleStatus,
        type: record.type,
        occurredAt: record.occurredAt.toISOString(),
        quantityText: record.quantityText,
        totalCost: record.totalCost,
        href: record.href,
      })),
    recentServiceRecords: currentServiceRecords
      .map(({ record, version, vehicle }) => ({
        recordId: record.id,
        vehicleId: record.vehicleId,
        vehicleDisplayName: vehicle.name,
        vehicleStatus: vehicle.status,
        type: version.type,
        title: version.title,
        occurredAt: version.occurredAt,
        createdAt: record.createdAt,
        totalCost: version.totalCost.toFixed(2),
        href: `/dashboard/vehicles/${record.vehicleId}/service/${record.id}`,
      }))
      .sort(compareRecentRecords)
      .slice(0, 5)
      .map((record) => ({
        recordId: record.recordId,
        vehicleId: record.vehicleId,
        vehicleDisplayName: record.vehicleDisplayName,
        vehicleStatus: record.vehicleStatus,
        type: record.type,
        title: record.title,
        occurredAt: record.occurredAt.toISOString(),
        totalCost: record.totalCost,
        href: record.href,
      })),
  };
}

export async function getDashboardOverview(
  actor: DashboardActor,
  range: DashboardRange,
  now = new Date(),
): Promise<DashboardOverview> {
  const prisma = getPrismaClient();
  const visibilityWhere = vehicleVisibilityWhere(actor);
  const vehicles = await prisma.vehicle.findMany({
    where: visibilityWhere,
    select: {
      id: true,
      name: true,
      status: true,
    },
  });

  if (vehicles.length === 0) {
    return buildDashboardOverview([], [], [], range, now);
  }

  const vehicleIds = vehicles.map((vehicle) => vehicle.id);
  const recordVisibilityWhere = canViewAllVehicles(actor.role)
    ? {}
    : {
        vehicle: {
          is: visibilityWhere,
        },
      };
  const [energyRecords, serviceRecords] = await Promise.all([
    prisma.energyRecord.findMany({
      where: {
        vehicleId: { in: vehicleIds },
        ...recordVisibilityWhere,
      },
      select: {
        id: true,
        vehicleId: true,
        type: true,
        createdAt: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            occurredAt: true,
            quantity: true,
            totalCost: true,
          },
        },
      },
    }),
    prisma.serviceRecord.findMany({
      where: {
        vehicleId: { in: vehicleIds },
        ...recordVisibilityWhere,
      },
      select: {
        id: true,
        vehicleId: true,
        createdAt: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            type: true,
            occurredAt: true,
            title: true,
            totalCost: true,
          },
        },
      },
    }),
  ]);

  return buildDashboardOverview(
    vehicles,
    energyRecords,
    serviceRecords,
    range,
    now,
  );
}
