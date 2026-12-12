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
  type PlanEventInput,
  type PlanOdometerInput,
} from "@/lib/maintenance-plan";
import type {
  MaintenanceEventVersionDto,
  MaintenancePageDto,
  MaintenanceRuleDto,
  MaintenanceRuleVersionDto,
} from "@/lib/maintenance-types";
import { buildOdometerTimeline } from "@/lib/odometer-timeline";
import { getPrismaClient } from "@/server/db/prisma";
import {
  loadVehicleReadings,
  toOdometerInputs,
} from "@/server/vehicle-observations/vehicle-observation-readings";

import {
  isMaintenanceAdmin,
  type MaintenanceViewer,
} from "./maintenance-actor";

const MAX_RULES = 300;
const MAX_EVENTS = 3000;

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

async function loadOdometer(vehicleId: string): Promise<{
  input: PlanOdometerInput;
  current: MaintenancePageDto["currentOdometer"];
}> {
  const readings = await loadVehicleReadings(getPrismaClient(), vehicleId);
  const timeline = buildOdometerTimeline(toOdometerInputs(readings));
  const current = timeline.current;

  return {
    input: {
      currentKm: current?.odometerKm ?? null,
      hasConflict: current?.status === "CONFLICT",
      resetDates: timeline.entries
        .filter((entry) => entry.startsSegment)
        .map((entry) => businessDateOf(entry.observedAt)),
    },
    current: current
      ? { km: current.odometerKm, observedAt: current.observedAt }
      : null,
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
      loadOdometer(vehicleId),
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
    const planEvents: PlanEventInput[] = ruleEvents
      .filter((event) => !event.versions[0]!.isVoided)
      .map((event) => {
        const version = event.versions[0]!;
        return {
          id: event.id,
          kind: version.kind,
          performedOn:
            version.performedOn === null
              ? null
              : dateColumnToBusinessDate(version.performedOn),
          datePrecision: version.datePrecision,
          odometerKm:
            version.odometerKm === null ? null : version.odometerKm.toString(),
          createdAt: event.createdAt.toISOString(),
        };
      });
    const ruleReadings = readings.filter(
      (reading) => reading.ruleId === rule.id,
    );
    const plan = computeMaintenancePlan({
      rule: current,
      events: planEvents,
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
        createdAt: reading.createdAt.toISOString(),
      })),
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
