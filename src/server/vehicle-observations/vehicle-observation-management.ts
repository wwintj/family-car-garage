import "server-only";

import { createHash } from "node:crypto";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  checkOdometerRollback,
  type OdometerReadingInput,
} from "@/lib/odometer-timeline";
import {
  canRecordFuelLevel,
  canRecordSoc,
  type OdometerRollbackDetailDto,
} from "@/lib/vehicle-observation-types";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockSessionRow,
  lockUserRow,
  lockVehicleAccessRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import { VehicleObservationError } from "./vehicle-observation-errors";
import {
  canCorrectVehicleObservation,
  canCreateVehicleObservation,
} from "./vehicle-observation-policy";
import {
  loadVehicleReadings,
  toOdometerInputs,
  type VehicleReading,
} from "./vehicle-observation-readings";
import type {
  CreateVehicleObservationInput,
  ImportedObservationInput,
  PatchVehicleObservationInput,
} from "./vehicle-observation-validation";

export type VehicleObservationActorSnapshot = {
  userId: string;
  sessionId: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

type ObservationMutationContext = VehicleObservationActorSnapshot &
  RequestContext;
type TransactionClient = Prisma.TransactionClient;

type ReadingFields = Omit<
  CreateVehicleObservationInput,
  "rollbackConfirmed"
> & { rollbackConfirmed: boolean };

async function lockAndReadBaseState(
  transaction: TransactionClient,
  actor: VehicleObservationActorSnapshot,
  vehicleId: string,
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);
  await lockVehicleRow(transaction, vehicleId);

  const [currentSession, currentActor, vehicle] = await Promise.all([
    transaction.session.findUnique({
      where: { id: actor.sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true },
    }),
    transaction.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, role: true, status: true, mustChangePassword: true },
    }),
    transaction.vehicle.findUnique({
      where: { id: vehicleId },
      select: { id: true, status: true, powertrain: true },
    }),
  ]);

  if (
    !currentSession ||
    currentSession.userId !== actor.userId ||
    currentSession.revokedAt !== null ||
    currentSession.expiresAt <= new Date()
  ) {
    throw new VehicleObservationError("UNAUTHENTICATED");
  }

  if (
    !currentActor ||
    currentActor.status !== "ACTIVE" ||
    currentActor.mustChangePassword
  ) {
    throw new VehicleObservationError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new VehicleObservationError("VEHICLE_NOT_FOUND");
  }

  return { actor: currentActor, vehicle };
}

function requireCompatibleFields(
  powertrain: Parameters<typeof canRecordSoc>[0],
  input: Pick<ReadingFields, "fuelLevelPercent" | "socPercent">,
) {
  if (
    (input.fuelLevelPercent !== null && !canRecordFuelLevel(powertrain)) ||
    (input.socPercent !== null && !canRecordSoc(powertrain))
  ) {
    throw new VehicleObservationError("INCOMPATIBLE_FIELD");
  }
}

function describeReading(reading: VehicleReading | undefined) {
  return reading
    ? {
        observedAt: reading.entry.observedAt,
        odometerKm: reading.entry.odometerKm ?? "",
        sourceLabel: reading.entry.sourceLabel,
      }
    : null;
}

type RollbackFlags = {
  confirmedBelowPrevious: boolean;
  confirmedAboveNext: boolean;
};

const NO_ROLLBACK: RollbackFlags = {
  confirmedBelowPrevious: false,
  confirmedAboveNext: false,
};

/**
 * Applies the rollback rule for a new or corrected reading. Returns which
 * directional acknowledgements the stored reading should carry: only the
 * inconsistencies that existed and that the user explicitly confirmed.
 */
function checkRollback(
  readings: readonly VehicleReading[],
  candidateId: string,
  input: ReadingFields,
): RollbackFlags {
  if (input.odometerKm === null) {
    return NO_ROLLBACK;
  }

  const others = readings.filter((reading) => reading.entry.id !== candidateId);
  const result = checkOdometerRollback(toOdometerInputs(others), {
    id: candidateId,
    source: "MANUAL",
    observedAt: input.observedAt.toISOString(),
    odometerKm: input.odometerKm,
    createdAt: new Date().toISOString(),
    isOdometerReset: input.isOdometerReset,
  });

  if (!result.previous && !result.next) {
    return NO_ROLLBACK;
  }

  if (!input.rollbackConfirmed) {
    const byId = new Map(others.map((reading) => [reading.entry.id, reading]));
    const detail: OdometerRollbackDetailDto = {
      previous: describeReading(
        result.previous ? byId.get(result.previous.id) : undefined,
      ),
      next: describeReading(result.next ? byId.get(result.next.id) : undefined),
    };

    throw new VehicleObservationError("ODOMETER_ROLLBACK", detail);
  }

  return {
    confirmedBelowPrevious: result.previous !== null,
    confirmedAboveNext: result.next !== null,
  };
}

function isAcknowledged(flags: RollbackFlags): boolean {
  return flags.confirmedBelowPrevious || flags.confirmedAboveNext;
}

function versionData(input: ReadingFields, flags: RollbackFlags) {
  return {
    observedAt: input.observedAt,
    odometerKm:
      input.odometerKm === null ? null : new Prisma.Decimal(input.odometerKm),
    fuelLevelPercent: input.fuelLevelPercent,
    socPercent: input.socPercent,
    rangeKm: input.rangeKm,
    isOdometerReset: input.isOdometerReset,
    confirmedBelowPrevious: flags.confirmedBelowPrevious,
    confirmedAboveNext: flags.confirmedAboveNext,
    notes: input.notes,
  };
}

function mapVersionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new VehicleObservationError("VERSION_CONFLICT");
  }

  throw error;
}

/** Locks the actor and vehicle and checks the actor may add readings. */
async function lockForCreate(
  transaction: TransactionClient,
  actor: VehicleObservationActorSnapshot,
  vehicleId: string,
) {
  const current = await lockAndReadBaseState(transaction, actor, vehicleId);
  let hasVehicleAccess = current.actor.role === "SUPER_ADMIN";

  if (!hasVehicleAccess) {
    await lockVehicleAccessRow(
      transaction,
      current.vehicle.id,
      current.actor.id,
    );
    const access = await transaction.vehicleAccess.findUnique({
      where: {
        vehicleId_userId: {
          vehicleId: current.vehicle.id,
          userId: current.actor.id,
        },
      },
      select: { id: true },
    });

    if (!access) {
      throw new VehicleObservationError("VEHICLE_NOT_FOUND");
    }

    hasVehicleAccess = true;
  }

  if (current.vehicle.status !== "ACTIVE") {
    throw new VehicleObservationError("VEHICLE_ARCHIVED");
  }

  if (
    !canCreateVehicleObservation(
      current.actor,
      current.vehicle,
      hasVehicleAccess,
    )
  ) {
    throw new VehicleObservationError("FORBIDDEN");
  }

  return current;
}

export async function createVehicleObservation(
  actor: ObservationMutationContext,
  vehicleId: string,
  input: CreateVehicleObservationInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const current = await lockForCreate(transaction, actor, vehicleId);

    requireCompatibleFields(current.vehicle.powertrain, input);

    const readings = await loadVehicleReadings(transaction, current.vehicle.id);
    const flags = checkRollback(readings, "observation:new", input);
    const rollbackConfirmed = isAcknowledged(flags);

    const observation = await transaction.vehicleObservation.create({
      data: {
        vehicleId: current.vehicle.id,
        source: "MANUAL",
        createdByUserId: current.actor.id,
      },
      select: { id: true },
    });

    await transaction.vehicleObservationVersion.create({
      data: {
        observationId: observation.id,
        versionNumber: 1,
        ...versionData(input, flags),
        isVoided: false,
        correctionReason: null,
        createdByUserId: current.actor.id,
      },
    });
    await appendAuditLog(
      {
        actorUserId: current.actor.id,
        action: AuditAction.VEHICLE_OBSERVATION_CREATED,
        targetType: "VehicleObservation",
        targetId: observation.id,
        metadata: {
          vehicleId: current.vehicle.id,
          versionNumber: 1,
          hasOdometer: input.odometerKm !== null,
          isOdometerReset: input.isOdometerReset,
          rollbackConfirmed,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { id: observation.id, rollbackConfirmed };
  });
}

const comparableFields = [
  "observedAt",
  "odometerKm",
  "fuelLevelPercent",
  "socPercent",
  "rangeKm",
  "isOdometerReset",
  "notes",
] as const;

export async function patchVehicleObservation(
  actor: ObservationMutationContext,
  vehicleId: string,
  observationId: string,
  input: PatchVehicleObservationInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndReadBaseState(transaction, actor, vehicleId);

      if (!canCorrectVehicleObservation(current.actor)) {
        throw new VehicleObservationError("FORBIDDEN");
      }

      const observation = await transaction.vehicleObservation.findFirst({
        where: { id: observationId, vehicleId: current.vehicle.id },
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
          },
        },
      });
      const latest = observation?.versions[0];

      if (!observation || !latest) {
        throw new VehicleObservationError("OBSERVATION_NOT_FOUND");
      }

      const versionNumber = latest.versionNumber + 1;
      let changedFields: string[];
      let flags: RollbackFlags = {
        confirmedBelowPrevious: latest.confirmedBelowPrevious,
        confirmedAboveNext: latest.confirmedAboveNext,
      };
      let isVoided = false;
      let fields: ReadingFields;

      if (input.action === "void") {
        if (latest.isVoided) {
          throw new VehicleObservationError("NO_CHANGES");
        }

        isVoided = true;
        changedFields = ["isVoided"];
        fields = {
          observedAt: latest.observedAt,
          odometerKm: latest.odometerKm?.toFixed(1) ?? null,
          fuelLevelPercent: latest.fuelLevelPercent,
          socPercent: latest.socPercent,
          rangeKm: latest.rangeKm,
          isOdometerReset: latest.isOdometerReset,
          rollbackConfirmed: isAcknowledged(flags),
          notes: latest.notes,
        };
      } else {
        requireCompatibleFields(current.vehicle.powertrain, input);
        fields = input;

        const previous = {
          observedAt: latest.observedAt.getTime(),
          odometerKm: latest.odometerKm?.toFixed(1) ?? null,
          fuelLevelPercent: latest.fuelLevelPercent,
          socPercent: latest.socPercent,
          rangeKm: latest.rangeKm,
          isOdometerReset: latest.isOdometerReset,
          notes: latest.notes,
        };
        const next = {
          observedAt: input.observedAt.getTime(),
          odometerKm:
            input.odometerKm === null
              ? null
              : new Prisma.Decimal(input.odometerKm).toFixed(1),
          fuelLevelPercent: input.fuelLevelPercent,
          socPercent: input.socPercent,
          rangeKm: input.rangeKm,
          isOdometerReset: input.isOdometerReset,
          notes: input.notes,
        };

        changedFields = comparableFields.filter(
          (field) => previous[field] !== next[field],
        );

        if (latest.isVoided) {
          // A correction of a voided observation restores it.
          changedFields.push("isVoided");
        }

        if (changedFields.length === 0) {
          throw new VehicleObservationError("NO_CHANGES");
        }

        const readings = await loadVehicleReadings(
          transaction,
          current.vehicle.id,
        );
        flags = checkRollback(readings, `observation:${observation.id}`, input);
      }

      await transaction.vehicleObservationVersion.create({
        data: {
          observationId: observation.id,
          versionNumber,
          ...versionData(fields, flags),
          isVoided,
          correctionReason: input.correctionReason,
          createdByUserId: current.actor.id,
        },
      });
      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.VEHICLE_OBSERVATION_CORRECTED,
          targetType: "VehicleObservation",
          targetId: observation.id,
          metadata: {
            vehicleId: current.vehicle.id,
            versionNumber,
            changedFields: [...changedFields].sort(),
            voided: isVoided,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return { versionNumber, voided: isVoided };
    });
  } catch (error) {
    mapVersionConflict(error);
  }
}

export type ObservationImportSkipReason = "ROLLBACK" | "INCOMPATIBLE_FIELD";

export type ObservationImportResult = {
  created: number;
  duplicates: number;
  skipped: { observedAt: string; reason: ObservationImportSkipReason }[];
};

/**
 * Content key for an imported reading, so importing the same log twice
 * does not create the same reading twice (unique per vehicle).
 */
export function obdImportKey(input: ImportedObservationInput): string {
  const content = [
    input.observedAt.toISOString(),
    input.odometerKm ?? "",
    input.fuelLevelPercent ?? "",
    input.socPercent ?? "",
    input.rangeKm ?? "",
  ].join("|");

  return `obd:${createHash("sha256").update(content).digest("hex")}`;
}

/**
 * M14: imports readings from an OBD app's log as source OBD_IMPORT. Uses the
 * same locks, access check, validation and rollback rule as a manual reading,
 * in one transaction. A reading that would roll the odometer back is never
 * confirmed automatically: it is skipped and reported.
 */
export async function importVehicleObservations(
  actor: ObservationMutationContext,
  vehicleId: string,
  inputs: readonly ImportedObservationInput[],
): Promise<ObservationImportResult> {
  return getPrismaClient().$transaction(
    async (transaction) => {
      const current = await lockForCreate(transaction, actor, vehicleId);
      const keyed = inputs
        .map((input) => ({ input, key: obdImportKey(input) }))
        .sort(
          (a, b) => a.input.observedAt.getTime() - b.input.observedAt.getTime(),
        );
      const existingKeys = new Set(
        (
          await transaction.vehicleObservation.findMany({
            where: {
              vehicleId: current.vehicle.id,
              externalKey: { in: keyed.map((item) => item.key) },
            },
            select: { externalKey: true },
          })
        ).map((item) => item.externalKey),
      );
      const timeline: OdometerReadingInput[] = toOdometerInputs(
        await loadVehicleReadings(transaction, current.vehicle.id),
      );
      const result: ObservationImportResult = {
        created: 0,
        duplicates: 0,
        skipped: [],
      };

      for (const { input, key } of keyed) {
        if (existingKeys.has(key)) {
          result.duplicates += 1;
          continue;
        }

        existingKeys.add(key);

        if (
          (input.fuelLevelPercent !== null &&
            !canRecordFuelLevel(current.vehicle.powertrain)) ||
          (input.socPercent !== null &&
            !canRecordSoc(current.vehicle.powertrain))
        ) {
          result.skipped.push({
            observedAt: input.observedAt.toISOString(),
            reason: "INCOMPATIBLE_FIELD",
          });
          continue;
        }

        const createdAt = new Date().toISOString();

        if (input.odometerKm !== null) {
          const check = checkOdometerRollback(timeline, {
            id: `import:${key}`,
            source: "MANUAL",
            observedAt: input.observedAt.toISOString(),
            odometerKm: input.odometerKm,
            createdAt,
            isOdometerReset: false,
          });

          if (check.previous || check.next) {
            result.skipped.push({
              observedAt: input.observedAt.toISOString(),
              reason: "ROLLBACK",
            });
            continue;
          }
        }

        const observation = await transaction.vehicleObservation.create({
          data: {
            vehicleId: current.vehicle.id,
            source: "OBD_IMPORT",
            externalKey: key,
            createdByUserId: current.actor.id,
          },
          select: { id: true },
        });

        await transaction.vehicleObservationVersion.create({
          data: {
            observationId: observation.id,
            versionNumber: 1,
            ...versionData(input, NO_ROLLBACK),
            isVoided: false,
            correctionReason: null,
            createdByUserId: current.actor.id,
          },
        });

        if (input.odometerKm !== null) {
          timeline.push({
            id: `observation:${observation.id}`,
            source: "MANUAL",
            observedAt: input.observedAt.toISOString(),
            odometerKm: input.odometerKm,
            createdAt,
            isOdometerReset: false,
          });
        }

        result.created += 1;
      }

      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.VEHICLE_OBSERVATIONS_IMPORTED,
          targetType: "Vehicle",
          targetId: current.vehicle.id,
          metadata: {
            source: "OBD_IMPORT",
            submitted: inputs.length,
            created: result.created,
            duplicates: result.duplicates,
            skipped: result.skipped.length,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return result;
    },
    { timeout: 30_000 },
  );
}
