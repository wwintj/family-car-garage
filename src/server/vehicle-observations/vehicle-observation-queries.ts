import "server-only";

import { buildOdometerTimeline } from "@/lib/odometer-timeline";
import type {
  VehicleLatestValueDto,
  VehicleObservationPageDto,
  VehicleStatusEntryDto,
} from "@/lib/vehicle-observation-types";
import { getPrismaClient } from "@/server/db/prisma";
import { vehicleAccessWhere } from "@/server/vehicle-specs/vehicle-spec-queries";

import {
  loadVehicleReadings,
  toOdometerInputs,
} from "./vehicle-observation-readings";

type ObservationQueryActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

function byObservedAtDesc(
  left: VehicleStatusEntryDto,
  right: VehicleStatusEntryDto,
): number {
  return (
    new Date(right.observedAt).getTime() - new Date(left.observedAt).getTime()
  );
}

function latestValue<T>(
  entries: readonly VehicleStatusEntryDto[],
  pick: (entry: VehicleStatusEntryDto) => T | null,
): VehicleLatestValueDto<T> {
  for (const entry of entries) {
    const value = pick(entry);

    if (value !== null) {
      return {
        value,
        observedAt: entry.observedAt,
        sourceLabel: entry.sourceLabel,
      };
    }
  }

  return null;
}

export async function getVehicleObservationPageForUser(
  actor: ObservationQueryActor,
  vehicleId: string,
): Promise<VehicleObservationPageDto | null> {
  const prisma = getPrismaClient();
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, ...vehicleAccessWhere(actor) },
    select: {
      id: true,
      name: true,
      brand: true,
      model: true,
      powertrain: true,
      status: true,
    },
  });

  if (!vehicle) {
    return null;
  }

  const readings = await loadVehicleReadings(prisma, vehicle.id);
  const timeline = buildOdometerTimeline(toOdometerInputs(readings));
  const timelineById = new Map(
    timeline.entries.map((entry) => [entry.id, entry]),
  );
  const entries: VehicleStatusEntryDto[] = [];
  const voided: VehicleStatusEntryDto[] = [];

  for (const reading of readings) {
    const timelineEntry = timelineById.get(reading.entry.id);
    const entry: VehicleStatusEntryDto = {
      ...reading.entry,
      odometerStatus: timelineEntry?.status ?? null,
      startsSegment: timelineEntry?.startsSegment ?? false,
    };

    (reading.isVoided ? voided : entries).push(entry);
  }

  entries.sort(byObservedAtDesc);
  voided.sort(byObservedAtDesc);

  const currentOdometer = timeline.current
    ? (entries.find((entry) => entry.id === timeline.current!.id) ?? null)
    : null;

  return {
    vehicle,
    entries,
    voided,
    current: {
      odometer: currentOdometer
        ? {
            value: currentOdometer.odometerKm!,
            observedAt: currentOdometer.observedAt,
            sourceLabel: currentOdometer.sourceLabel,
            needsReview: currentOdometer.odometerStatus === "CONFLICT",
          }
        : null,
      soc: latestValue(entries, (entry) => entry.socPercent),
      fuelLevel: latestValue(entries, (entry) => entry.fuelLevelPercent),
      range: latestValue(entries, (entry) => entry.rangeKm),
    },
    conflictCount: timeline.conflictCount,
  };
}
