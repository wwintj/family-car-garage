import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  businessDateOf,
  dateColumnToBusinessDate,
  type BusinessDate,
} from "@/lib/business-date";
import {
  comparePlans,
  computeMaintenancePlan,
  detectRuleConflicts,
  type PlanCbsInput,
  type PlanEventInput,
  type PlanOdometerInput,
} from "@/lib/maintenance-plan";
import type {
  MaintenanceActionName,
  MaintenanceEventKindName,
  MaintenanceDatePrecisionName,
  MaintenancePlanDto,
  MaintenanceRuleKindName,
} from "@/lib/maintenance-types";
import { buildOdometerTimeline } from "@/lib/odometer-timeline";
import {
  loadVehicleReadings,
  toOdometerInputs,
} from "@/server/vehicle-observations/vehicle-observation-readings";

export const MAX_RULES = 300;
export const MAX_EVENTS = 3000;

type PlanClient = Prisma.TransactionClient;

export type VehicleOdometer = {
  input: PlanOdometerInput;
  current: { km: string; observedAt: string } | null;
};

/** The unified odometer (M2) reduced to what the plan engine needs. */
export async function loadOdometer(
  client: PlanClient,
  vehicleId: string,
): Promise<VehicleOdometer> {
  const readings = await loadVehicleReadings(client, vehicleId);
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

type EventRow = {
  id: string;
  createdAt: Date;
  versions: Array<{
    kind: MaintenanceEventKindName;
    performedOn: Date | null;
    datePrecision: MaintenanceDatePrecisionName;
    odometerKm: Prisma.Decimal | null;
    isVoided: boolean;
  }>;
};

/** Latest version of each event; voided events do not count. */
export function toPlanEvents(rows: readonly EventRow[]): PlanEventInput[] {
  return rows.flatMap((event) => {
    const version = event.versions[0];
    if (!version || version.isVoided) return [];

    return [
      {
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
      },
    ];
  });
}

type CbsRow = {
  id: string;
  observedOn: Date;
  dueOn: Date | null;
  remainingKm: number | null;
  odometerKm: Prisma.Decimal | null;
  createdAt: Date;
};

export function toPlanCbs(rows: readonly CbsRow[]): PlanCbsInput[] {
  return rows.map((reading) => ({
    id: reading.id,
    observedOn: dateColumnToBusinessDate(reading.observedOn),
    dueOn:
      reading.dueOn === null ? null : dateColumnToBusinessDate(reading.dueOn),
    remainingKm: reading.remainingKm,
    odometerKm:
      reading.odometerKm === null ? null : reading.odometerKm.toString(),
    createdAt: reading.createdAt.toISOString(),
  }));
}

export type VehiclePlan = {
  ruleId: string;
  itemName: string;
  action: MaintenanceActionName;
  kind: MaintenanceRuleKindName;
  isActive: boolean;
  reminderDays: string;
  reminderKm: string;
  plan: MaintenancePlanDto;
  hasConflict: boolean;
};

/**
 * Every rule of one vehicle with its plan, computed exactly as on the
 * maintenance page. Shared by the calendar, the dashboard and the reminder
 * job so they never disagree about what is due.
 */
export async function loadVehiclePlans(
  client: PlanClient,
  vehicleId: string,
  today: BusinessDate,
): Promise<{ plans: VehiclePlan[]; odometer: VehicleOdometer }> {
  const [rules, events, readings, odometer] = await Promise.all([
    client.maintenanceRule.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "asc" },
      take: MAX_RULES,
    }),
    client.maintenanceEvent.findMany({
      where: { vehicleId },
      select: {
        id: true,
        ruleId: true,
        createdAt: true,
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
      orderBy: { createdAt: "desc" },
      take: MAX_EVENTS,
    }),
    client.maintenanceCbsReading.findMany({
      where: { rule: { vehicleId } },
      select: {
        id: true,
        ruleId: true,
        observedOn: true,
        dueOn: true,
        remainingKm: true,
        odometerKm: true,
        createdAt: true,
      },
      orderBy: [{ observedOn: "desc" }, { createdAt: "desc" }],
      take: MAX_EVENTS,
    }),
    loadOdometer(client, vehicleId),
  ]);

  const conflicts = detectRuleConflicts(
    rules.flatMap((rule) =>
      rule.versions[0] ? [{ id: rule.id, rule: rule.versions[0] }] : [],
    ),
  );

  const plans = rules.flatMap((rule): VehiclePlan[] => {
    const current = rule.versions[0];
    if (!current) return [];

    const plan = computeMaintenancePlan({
      rule: current,
      events: toPlanEvents(events.filter((event) => event.ruleId === rule.id)),
      cbsReadings: toPlanCbs(
        readings.filter((reading) => reading.ruleId === rule.id),
      ),
      odometer: odometer.input,
      today,
    });

    return [
      {
        ruleId: rule.id,
        itemName: current.itemName,
        action: current.action,
        kind: current.kind,
        isActive: current.isActive,
        reminderDays: current.reminderDays,
        reminderKm: current.reminderKm,
        plan,
        hasConflict: conflicts.has(rule.id),
      },
    ];
  });

  plans.sort((left, right) => comparePlans(left, right));
  return { plans, odometer };
}
