import "server-only";

import { businessDateOf, dateColumnToBusinessDate } from "@/lib/business-date";
import { normalizeRuleName } from "@/lib/maintenance-plan";
import type { PartsHistoryDto } from "@/lib/reminder-types";
import { getPrismaClient } from "@/server/db/prisma";
import {
  knowledgeVehicleWhere,
  type KnowledgeViewer,
} from "@/server/knowledge/knowledge-actor";

const MAX_SERVICE_RECORDS = 1000;

/**
 * Read-only parts history built from existing records on every read: the
 * latest version of each service item (M1 records) and of each maintenance
 * event (M5). Nothing is copied; M7 adds a parts catalogue. Null when the
 * vehicle is missing or not visible (the page returns 404).
 */
export async function getPartsHistory(
  viewer: KnowledgeViewer,
  vehicleId: string,
): Promise<PartsHistoryDto | null> {
  const prisma = getPrismaClient();
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true },
  });
  if (!vehicle) return null;

  const [records, rules] = await Promise.all([
    prisma.serviceRecord.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: {
          select: { title: true, occurredAt: true, odometerKm: true },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
        items: {
          select: {
            versions: {
              select: {
                category: true,
                name: true,
                quantity: true,
                unit: true,
                brand: true,
                modelNumber: true,
                partNumber: true,
                source: true,
              },
              orderBy: { versionNumber: "desc" },
              take: 1,
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: MAX_SERVICE_RECORDS,
    }),
    prisma.maintenanceRule.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: {
          select: { itemName: true },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
        events: {
          select: {
            id: true,
            serviceRecordId: true,
            versions: {
              select: {
                kind: true,
                performedOn: true,
                datePrecision: true,
                odometerKm: true,
                isVoided: true,
              },
              orderBy: { versionNumber: "desc" },
              take: 1,
            },
          },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const groups = new Map<string, PartsHistoryDto["parts"][number]>();

  for (const record of records) {
    const recordVersion = record.versions[0];
    if (!recordVersion) continue;

    for (const item of record.items) {
      const version = item.versions[0];
      if (!version) continue;

      const partNumber = version.partNumber?.trim() || null;
      const key = `${normalizeRuleName(version.name)}|${
        partNumber ? normalizeRuleName(partNumber) : ""
      }`;
      const group = groups.get(key) ?? {
        name: version.name,
        partNumber,
        entries: [],
      };
      group.entries.push({
        serviceRecordId: record.id,
        serviceTitle: recordVersion.title,
        occurredOn: businessDateOf(recordVersion.occurredAt),
        odometerKm:
          recordVersion.odometerKm === null
            ? null
            : recordVersion.odometerKm.toString(),
        category: version.category,
        quantity: version.quantity.toString(),
        unit: version.unit,
        brand: version.brand,
        modelNumber: version.modelNumber,
        partNumber,
        source: version.source,
      });
      groups.set(key, group);
    }
  }

  const parts = [...groups.values()];
  for (const part of parts) {
    part.entries.sort((left, right) =>
      right.occurredOn.localeCompare(left.occurredOn),
    );
  }
  parts.sort(
    (left, right) =>
      (right.entries[0]?.occurredOn ?? "").localeCompare(
        left.entries[0]?.occurredOn ?? "",
      ) || left.name.localeCompare(right.name, "zh-CN"),
  );

  const maintenance = rules.flatMap((rule) => {
    const itemName = rule.versions[0]?.itemName;
    if (!itemName) return [];

    const entries = rule.events.flatMap((event) => {
      const version = event.versions[0];
      if (!version || version.isVoided) return [];
      return [
        {
          eventId: event.id,
          kind: version.kind,
          performedOn:
            version.performedOn === null
              ? null
              : dateColumnToBusinessDate(version.performedOn),
          datePrecision: version.datePrecision,
          odometerKm:
            version.odometerKm === null ? null : version.odometerKm.toString(),
          serviceRecordId: event.serviceRecordId,
        },
      ];
    });
    entries.sort((left, right) =>
      (right.performedOn ?? "").localeCompare(left.performedOn ?? ""),
    );

    return entries.length > 0 ? [{ ruleId: rule.id, itemName, entries }] : [];
  });

  return { vehicle, parts, maintenance };
}
