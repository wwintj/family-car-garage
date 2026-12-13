import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { OdometerReadingInput } from "@/lib/odometer-timeline";
import type {
  VehicleObservationVersionDto,
  VehicleStatusEntryDto,
} from "@/lib/vehicle-observation-types";

type ReadingClient = Pick<
  Prisma.TransactionClient,
  "vehicleObservation" | "energyRecord" | "serviceRecord"
>;

const observationVersionSelect = {
  versionNumber: true,
  observedAt: true,
  odometerKm: true,
  fuelLevelPercent: true,
  socPercent: true,
  rangeKm: true,
  isOdometerReset: true,
  confirmedBelowPrevious: true,
  confirmedAboveNext: true,
  notes: true,
  isVoided: true,
  correctionReason: true,
  createdAt: true,
  createdBy: { select: { displayName: true } },
} satisfies Prisma.VehicleObservationVersionSelect;

type ObservationVersionRow = Prisma.VehicleObservationVersionGetPayload<{
  select: typeof observationVersionSelect;
}>;

function mapObservationVersion(
  version: ObservationVersionRow,
): VehicleObservationVersionDto {
  return {
    versionNumber: version.versionNumber,
    observedAt: version.observedAt.toISOString(),
    odometerKm: version.odometerKm?.toString() ?? null,
    fuelLevelPercent: version.fuelLevelPercent,
    socPercent: version.socPercent,
    rangeKm: version.rangeKm,
    isOdometerReset: version.isOdometerReset,
    rollbackConfirmed:
      version.confirmedBelowPrevious || version.confirmedAboveNext,
    notes: version.notes,
    isVoided: version.isVoided,
    correctionReason: version.correctionReason,
    createdAt: version.createdAt.toISOString(),
    createdByName: version.createdBy.displayName,
  };
}

/** Odometer readings normalised to one decimal place, e.g. "12345.0". */
function formatOdometer(value: Prisma.Decimal | null): string | null {
  return value === null ? null : value.toFixed(1);
}

export type VehicleReading = {
  entry: Omit<VehicleStatusEntryDto, "odometerStatus" | "startsSegment">;
  createdAt: string;
  confirmedBelowPrevious: boolean;
  confirmedAboveNext: boolean;
  isVoided: boolean;
};

/**
 * Loads every reading source for one vehicle: manual observations and the
 * latest version of each energy and service record. Nothing is copied; the
 * unified view is rebuilt from the source records on every read.
 */
export async function loadVehicleReadings(
  client: ReadingClient,
  vehicleId: string,
): Promise<VehicleReading[]> {
  const [observations, energyRecords, serviceRecords] = await Promise.all([
    client.vehicleObservation.findMany({
      where: { vehicleId },
      select: {
        id: true,
        source: true,
        createdAt: true,
        versions: {
          select: observationVersionSelect,
          orderBy: { versionNumber: "desc" },
        },
      },
    }),
    client.energyRecord.findMany({
      where: { vehicleId },
      select: {
        id: true,
        type: true,
        createdAt: true,
        versions: {
          select: {
            occurredAt: true,
            odometerKm: true,
            endSoc: true,
            createdBy: { select: { displayName: true } },
          },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
    }),
    client.serviceRecord.findMany({
      where: { vehicleId },
      select: {
        id: true,
        createdAt: true,
        versions: {
          select: {
            type: true,
            occurredAt: true,
            odometerKm: true,
            title: true,
            createdBy: { select: { displayName: true } },
          },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
    }),
  ]);

  const readings: VehicleReading[] = [];

  for (const observation of observations) {
    const [latest] = observation.versions;

    if (!latest) {
      continue;
    }

    readings.push({
      entry: {
        id: `observation:${observation.id}`,
        source: "MANUAL",
        sourceId: observation.id,
        sourceLabel: observation.source === "OBD_IMPORT" ? "OBD 导入" : "手动",
        href: null,
        observedAt: latest.observedAt.toISOString(),
        odometerKm: formatOdometer(latest.odometerKm),
        fuelLevelPercent: latest.fuelLevelPercent,
        socPercent: latest.socPercent,
        rangeKm: latest.rangeKm,
        isOdometerReset: latest.isOdometerReset,
        notes: latest.notes,
        createdByName: latest.createdBy.displayName,
        history: observation.versions.map(mapObservationVersion),
      },
      createdAt: observation.createdAt.toISOString(),
      confirmedBelowPrevious: latest.confirmedBelowPrevious,
      confirmedAboveNext: latest.confirmedAboveNext,
      isVoided: latest.isVoided,
    });
  }

  for (const record of energyRecords) {
    const [latest] = record.versions;

    if (!latest || (latest.odometerKm === null && latest.endSoc === null)) {
      continue;
    }

    readings.push({
      entry: {
        id: `energy:${record.id}`,
        source: "ENERGY_RECORD",
        sourceId: record.id,
        sourceLabel: record.type === "FUEL" ? "加油" : "充电",
        href: `/dashboard/vehicles/${encodeURIComponent(vehicleId)}/energy`,
        observedAt: latest.occurredAt.toISOString(),
        odometerKm: formatOdometer(latest.odometerKm),
        fuelLevelPercent: null,
        socPercent: record.type === "CHARGING" ? latest.endSoc : null,
        rangeKm: null,
        isOdometerReset: false,
        notes: null,
        createdByName: latest.createdBy.displayName,
        history: [],
      },
      createdAt: record.createdAt.toISOString(),
      confirmedBelowPrevious: false,
      confirmedAboveNext: false,
      isVoided: false,
    });
  }

  for (const record of serviceRecords) {
    const [latest] = record.versions;

    if (!latest || latest.odometerKm === null) {
      continue;
    }

    readings.push({
      entry: {
        id: `service:${record.id}`,
        source: "SERVICE_RECORD",
        sourceId: record.id,
        sourceLabel: latest.type === "MAINTENANCE" ? "保养" : "维修",
        href: `/dashboard/vehicles/${encodeURIComponent(vehicleId)}/service/${encodeURIComponent(record.id)}`,
        observedAt: latest.occurredAt.toISOString(),
        odometerKm: formatOdometer(latest.odometerKm),
        fuelLevelPercent: null,
        socPercent: null,
        rangeKm: null,
        isOdometerReset: false,
        notes: latest.title,
        createdByName: latest.createdBy.displayName,
        history: [],
      },
      createdAt: record.createdAt.toISOString(),
      confirmedBelowPrevious: false,
      confirmedAboveNext: false,
      isVoided: false,
    });
  }

  return readings;
}

/** Odometer inputs for the timeline algorithm, voided readings excluded. */
export function toOdometerInputs(
  readings: readonly VehicleReading[],
): OdometerReadingInput[] {
  return readings
    .filter((reading) => !reading.isVoided && reading.entry.odometerKm !== null)
    .map((reading) => ({
      id: reading.entry.id,
      source: reading.entry.source,
      observedAt: reading.entry.observedAt,
      odometerKm: reading.entry.odometerKm!,
      createdAt: reading.createdAt,
      isOdometerReset: reading.entry.isOdometerReset,
      confirmedBelowPrevious: reading.confirmedBelowPrevious,
      confirmedAboveNext: reading.confirmedAboveNext,
    }));
}
