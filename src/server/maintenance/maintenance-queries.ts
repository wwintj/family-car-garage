import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  businessDateOf,
  businessToday,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import {
  comparePlans,
  computeMaintenancePlan,
  detectRuleConflicts,
} from "@/lib/maintenance-plan";
import type {
  MaintenanceEventVersionDto,
  MaintenancePageDto,
  MaintenanceRuleDto,
  MaintenanceRuleVersionDto,
} from "@/lib/maintenance-types";
import { getPrismaClient } from "@/server/db/prisma";

import {
  isMaintenanceAdmin,
  type MaintenanceViewer,
} from "./maintenance-actor";
import {
  loadOdometer,
  MAX_EVENTS,
  MAX_RULES,
  toPlanCbs,
  toPlanEvents,
} from "./maintenance-plans";

const ruleVersionSelect = {
  id: true,
  versionNumber: true,
  itemName: true,
  action: true,
  kind: true,
  category: true,
  firstIntervalKm: true,
  firstIntervalMonths: true,
  intervalKm: true,
  intervalMonths: true,
  condition: true,
  notes: true,
  isActive: true,
  changeReason: true,
  reminderDays: true,
  reminderKm: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
} satisfies Prisma.MaintenanceRuleVersionSelect;

const eventVersionSelect = {
  id: true,
  versionNumber: true,
  kind: true,
  performedOn: true,
  datePrecision: true,
  odometerKm: true,
  notes: true,
  isVoided: true,
  correctionReason: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
} satisfies Prisma.MaintenanceEventVersionSelect;

type RuleVersionRow = Prisma.MaintenanceRuleVersionGetPayload<{
  select: typeof ruleVersionSelect;
}>;
type EventVersionRow = Prisma.MaintenanceEventVersionGetPayload<{
  select: typeof eventVersionSelect;
}>;

function toRuleVersionDto(row: RuleVersionRow): MaintenanceRuleVersionDto {
  return {
    id: row.id,
    versionNumber: row.versionNumber,
    itemName: row.itemName,
    action: row.action,
    kind: row.kind,
    category: row.category,
    firstIntervalKm: row.firstIntervalKm,
    firstIntervalMonths: row.firstIntervalMonths,
    intervalKm: row.intervalKm,
    intervalMonths: row.intervalMonths,
    condition: row.condition,
    notes: row.notes,
    isActive: row.isActive,
    changeReason: row.changeReason,
    reminderDays: row.reminderDays,
    reminderKm: row.reminderKm,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy.displayName,
  };
}

function toEventVersionDto(row: EventVersionRow): MaintenanceEventVersionDto {
  return {
    id: row.id,
    versionNumber: row.versionNumber,
    kind: row.kind,
    performedOn:
      row.performedOn === null
        ? null
        : dateColumnToBusinessDate(row.performedOn),
    datePrecision: row.datePrecision,
    odometerKm: row.odometerKm === null ? null : row.odometerKm.toString(),
    notes: row.notes,
    isVoided: row.isVoided,
    correctionReason: row.correctionReason,
    createdAt: row.createdAt.toISOString(),
    createdByName: row.createdBy.displayName,
  };
}

/**
 * Everything the maintenance page shows, with every plan computed from the
 * current rule versions and all valid events. Null when the vehicle is
 * missing or not visible to the viewer (the page then returns 404).
 */
export async function getMaintenancePage(
  viewer: MaintenanceViewer,
  vehicleId: string,
  now: Date = new Date(),
): Promise<MaintenancePageDto | null> {
  const prisma = getPrismaClient();
  const vehicle = await prisma.vehicle.findFirst({
    where: {
      id: vehicleId,
      ...(viewer.role === "SUPER_ADMIN"
        ? {}
        : { accessGrants: { some: { userId: viewer.id } } }),
    },
    select: { id: true, name: true, status: true },
  });

  if (!vehicle) return null;

  const admin = isMaintenanceAdmin(viewer);
  const [rules, events, readings, odometer, drafts, serviceRecords] =
    await Promise.all([
      prisma.maintenanceRule.findMany({
        where: { vehicleId },
        select: {
          id: true,
          ruleDraftId: true,
          ruleDraft: {
            select: {
              documentVersion: {
                select: {
                  document: { select: { title: true, trustLevel: true } },
                },
              },
              sourceReferences: {
                select: { pageNumber: true },
                orderBy: { createdAt: "asc" },
                take: 1,
              },
            },
          },
          versions: {
            select: ruleVersionSelect,
            orderBy: { versionNumber: "desc" },
          },
        },
        orderBy: { createdAt: "asc" },
        take: MAX_RULES,
      }),
      prisma.maintenanceEvent.findMany({
        where: { vehicleId },
        select: {
          id: true,
          ruleId: true,
          createdAt: true,
          serviceRecord: {
            select: {
              id: true,
              versions: {
                select: { title: true },
                orderBy: { versionNumber: "desc" },
                take: 1,
              },
            },
          },
          versions: {
            select: eventVersionSelect,
            orderBy: { versionNumber: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
        take: MAX_EVENTS,
      }),
      prisma.maintenanceCbsReading.findMany({
        where: { rule: { vehicleId } },
        select: {
          id: true,
          ruleId: true,
          observedOn: true,
          dueOn: true,
          remainingKm: true,
          odometerKm: true,
          notes: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
        },
        orderBy: [{ observedOn: "desc" }, { createdAt: "desc" }],
        take: MAX_EVENTS,
      }),
      loadOdometer(prisma, vehicleId),
      admin
        ? prisma.ruleDraft.findMany({
            where: { vehicleId, status: "CONFIRMED", maintenanceRule: null },
            select: {
              id: true,
              itemName: true,
              action: true,
              firstIntervalKm: true,
              firstIntervalMonths: true,
              intervalKm: true,
              intervalMonths: true,
              condition: true,
              notes: true,
            },
            orderBy: { createdAt: "asc" },
            take: 200,
          })
        : Promise.resolve([]),
      prisma.serviceRecord.findMany({
        where: { vehicleId },
        select: {
          id: true,
          versions: {
            select: { title: true, occurredAt: true, odometerKm: true },
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
        },
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
    ]);

  const today = businessToday(now);
  const conflicts = detectRuleConflicts(
    rules.flatMap((rule) =>
      rule.versions[0] ? [{ id: rule.id, rule: rule.versions[0] }] : [],
    ),
  );

  const ruleDtos: MaintenanceRuleDto[] = rules.flatMap((rule) => {
    const current = rule.versions[0];
    if (!current) return [];

    const ruleEvents = events.filter(
      (event) => event.ruleId === rule.id && event.versions[0],
    );
    const ruleReadings = readings.filter(
      (reading) => reading.ruleId === rule.id,
    );
    const plan = computeMaintenancePlan({
      rule: current,
      events: toPlanEvents(ruleEvents),
      cbsReadings: toPlanCbs(ruleReadings),
      odometer: odometer.input,
      today,
    });
    const document = rule.ruleDraft?.documentVersion?.document ?? null;

    return [
      {
        id: rule.id,
        ruleDraftId: rule.ruleDraftId,
        source: document
          ? {
              documentTitle: document.title,
              pageNumber:
                rule.ruleDraft?.sourceReferences[0]?.pageNumber ?? null,
              trustLevel: document.trustLevel,
            }
          : null,
        current: toRuleVersionDto(current),
        history: rule.versions.map(toRuleVersionDto),
        plan,
        hasConflict: conflicts.has(rule.id),
        events: ruleEvents.map((event) => ({
          id: event.id,
          ruleId: event.ruleId,
          serviceRecord: event.serviceRecord
            ? {
                id: event.serviceRecord.id,
                title: event.serviceRecord.versions[0]?.title ?? "",
              }
            : null,
          current: toEventVersionDto(event.versions[0]!),
          history: event.versions.map(toEventVersionDto),
        })),
        cbsReadings: ruleReadings.map((reading) => ({
          id: reading.id,
          observedOn: dateColumnToBusinessDate(reading.observedOn),
          dueOn:
            reading.dueOn === null
              ? null
              : dateColumnToBusinessDate(reading.dueOn),
          remainingKm: reading.remainingKm,
          odometerKm:
            reading.odometerKm === null ? null : reading.odometerKm.toString(),
          notes: reading.notes,
          createdAt: reading.createdAt.toISOString(),
          createdByName: reading.createdBy.displayName,
        })),
      },
    ];
  });

  ruleDtos.sort((left, right) =>
    comparePlans(
      { plan: left.plan, itemName: left.current.itemName },
      { plan: right.plan, itemName: right.current.itemName },
    ),
  );

  const active = vehicle.status === "ACTIVE";

  return {
    vehicle: { id: vehicle.id, name: vehicle.name, status: vehicle.status },
    today,
    currentOdometer: odometer.current,
    odometerConflict: odometer.input.hasConflict,
    canManage: admin && active,
    canRecord:
      active && viewer.status === "ACTIVE" && !viewer.mustChangePassword,
    rules: ruleDtos,
    confirmedDrafts: drafts,
    serviceRecords: serviceRecords.flatMap((record) => {
      const version = record.versions[0];
      return version
        ? [
            {
              id: record.id,
              title: version.title,
              occurredOn: businessDateOf(version.occurredAt),
              odometerKm:
                version.odometerKm === null
                  ? null
                  : version.odometerKm.toString(),
            },
          ]
        : [];
    }),
  };
}
