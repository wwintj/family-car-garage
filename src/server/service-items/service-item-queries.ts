import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { getSafePurchaseUrl } from "@/lib/service-item-format";
import type {
  ServiceItemDetailDto,
  ServiceItemSectionDto,
  ServiceItemVersionDto,
} from "@/lib/service-item-types";
import { getPrismaClient } from "@/server/db/prisma";
import { canViewAllVehicles } from "@/server/vehicles/vehicle-management-policy";

type QueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

const versionSelect = {
  id: true,
  versionNumber: true,
  category: true,
  name: true,
  quantity: true,
  unit: true,
  totalCost: true,
  source: true,
  brand: true,
  modelNumber: true,
  partNumber: true,
  supplierName: true,
  purchaseUrl: true,
  notes: true,
  correctionReason: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
} satisfies Prisma.ServiceItemVersionSelect;

function accessWhere(actor: QueryActor) {
  return canViewAllVehicles(actor.role)
    ? {}
    : { accessGrants: { some: { userId: actor.id } } };
}

function mapVersion(
  version: Prisma.ServiceItemVersionGetPayload<{
    select: typeof versionSelect;
  }>,
): ServiceItemVersionDto {
  return {
    id: version.id,
    versionNumber: version.versionNumber,
    category: version.category,
    name: version.name,
    quantity: version.quantity.toString(),
    unit: version.unit,
    totalCost: version.totalCost?.toString() ?? null,
    source: version.source,
    brand: version.brand,
    modelNumber: version.modelNumber,
    partNumber: version.partNumber,
    supplierName: version.supplierName,
    purchaseUrl: getSafePurchaseUrl(version.purchaseUrl),
    notes: version.notes,
    correctionReason: version.correctionReason,
    createdByDisplayName: version.createdBy.displayName,
    createdAt: version.createdAt.toISOString(),
  };
}

export function summarizeServiceItems(
  items: Array<{ currentVersion: ServiceItemVersionDto }>,
): ServiceItemSectionDto["summary"] {
  let hasCost = false;
  const totalCost = items.reduce((sum, item) => {
    if (item.currentVersion.totalCost === null) {
      return sum;
    }

    hasCost = true;
    return sum.plus(item.currentVersion.totalCost);
  }, new Prisma.Decimal(0));

  return {
    count: items.length,
    totalCost: hasCost ? totalCost.toFixed(2) : null,
  };
}

export async function getServiceItemSectionForUser(
  actor: QueryActor,
  vehicleId: string,
  serviceRecordId: string,
): Promise<ServiceItemSectionDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...accessWhere(actor) },
    select: {
      serviceRecords: {
        where: { id: serviceRecordId },
        take: 1,
        select: {
          items: {
            orderBy: { createdAt: "desc" },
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
      },
    },
  });
  const record = vehicle?.serviceRecords[0];

  if (!vehicle || !record) {
    return null;
  }

  const items = record.items.flatMap((item) => {
    const currentVersion = item.versions[0];

    return currentVersion
      ? [
          {
            id: item.id,
            createdAt: item.createdAt.toISOString(),
            createdByDisplayName: item.createdBy.displayName,
            versionCount: item._count.versions,
            currentVersion: mapVersion(currentVersion),
          },
        ]
      : [];
  });

  return { items, summary: summarizeServiceItems(items) };
}

export async function getServiceItemForUser(
  actor: QueryActor,
  vehicleId: string,
  serviceRecordId: string,
  itemId: string,
): Promise<ServiceItemDetailDto | null> {
  const vehicle = await getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...accessWhere(actor) },
    select: {
      id: true,
      name: true,
      brand: true,
      model: true,
      status: true,
      serviceRecords: {
        where: { id: serviceRecordId },
        take: 1,
        select: {
          id: true,
          versions: {
            select: { title: true },
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
          items: {
            where: { id: itemId },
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
      },
    },
  });
  const record = vehicle?.serviceRecords[0];
  const item = record?.items[0];
  const serviceTitle = record?.versions[0]?.title;

  if (!vehicle || !record || !item || !serviceTitle) {
    return null;
  }

  return {
    id: item.id,
    createdAt: item.createdAt.toISOString(),
    createdByDisplayName: item.createdBy.displayName,
    // Plain fields only: the raw vehicle object still carries Prisma relations.
    vehicle: {
      id: vehicle.id,
      name: vehicle.name,
      brand: vehicle.brand,
      model: vehicle.model,
      status: vehicle.status,
    },
    serviceRecord: { id: record.id, title: serviceTitle },
    versions: item.versions.map(mapVersion),
  };
}
