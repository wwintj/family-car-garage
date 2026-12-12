import "server-only";

import { businessToday, dateColumnToBusinessDate } from "@/lib/business-date";
import { readBands } from "@/lib/tariff-estimate";
import type { TariffDto, TariffPageDto } from "@/lib/tariff-types";
import { getPrismaClient } from "@/server/db/prisma";

/** Household tariffs with every rate row (newest effective date first). */
export async function listTariffs(
  includeArchived: boolean,
): Promise<TariffDto[]> {
  const tariffs = await getPrismaClient().tariff.findMany({
    where: includeArchived ? {} : { isArchived: false },
    orderBy: [{ isArchived: "asc" }, { name: "asc" }],
    take: 50,
    select: {
      id: true,
      name: true,
      notes: true,
      isArchived: true,
      rates: {
        orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          effectiveFrom: true,
          kind: true,
          fixedPrice: true,
          bands: true,
          note: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
          _count: { select: { energyVersions: true } },
        },
      },
    },
  });

  return tariffs.map((tariff) => ({
    id: tariff.id,
    name: tariff.name,
    notes: tariff.notes,
    isArchived: tariff.isArchived,
    usageCount: tariff.rates.reduce(
      (sum, rate) => sum + rate._count.energyVersions,
      0,
    ),
    rates: tariff.rates.map((rate) => ({
      id: rate.id,
      effectiveFrom: dateColumnToBusinessDate(rate.effectiveFrom),
      kind: rate.kind,
      fixedPrice: rate.fixedPrice?.toFixed(4) ?? null,
      bands: readBands(rate.bands),
      note: rate.note,
      createdAt: rate.createdAt.toISOString(),
      createdByName: rate.createdBy.displayName,
    })),
  }));
}

export async function getTariffPage(viewer: {
  role: string;
}): Promise<TariffPageDto> {
  return {
    tariffs: await listTariffs(true),
    canManage: viewer.role === "SUPER_ADMIN",
    today: businessToday(),
  };
}
