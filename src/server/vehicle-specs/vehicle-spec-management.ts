import "server-only";

import { randomBytes } from "node:crypto";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  MAX_SPECS_PER_SCOPE,
  getVehicleSpecDefinition,
  isSpecApplicableToPowertrain,
} from "@/lib/vehicle-spec-catalog";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockSessionRow,
  lockUserRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import { VehicleSpecError } from "./vehicle-spec-errors";
import { canEditVehicleSpecs } from "./vehicle-spec-policy";
import {
  NEW_CUSTOM_SPEC_KEY,
  type RemoveVehicleSpecInput,
  type SetVehicleSpecInput,
} from "./vehicle-spec-validation";

export type VehicleSpecActorSnapshot = {
  userId: string;
  sessionId: string;
};

type VehicleSpecMutationContext = VehicleSpecActorSnapshot & RequestContext;
type TransactionClient = Prisma.TransactionClient;

const latestVersionSelect = {
  versionNumber: true,
  value: true,
  unit: true,
  customLabel: true,
  source: true,
  sourceNote: true,
  confirmation: true,
  isRemoved: true,
} satisfies Prisma.VehicleSpecificationVersionSelect;

async function lockAndRequireSpecEditor(
  transaction: TransactionClient,
  actor: VehicleSpecActorSnapshot,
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
    throw new VehicleSpecError("UNAUTHENTICATED");
  }

  if (!currentActor || !canEditVehicleSpecs(currentActor)) {
    throw new VehicleSpecError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new VehicleSpecError("VEHICLE_NOT_FOUND");
  }

  if (vehicle.status !== "ACTIVE") {
    throw new VehicleSpecError("VEHICLE_ARCHIVED");
  }

  return { actor: currentActor, vehicle };
}

async function findSpecWithLatestVersion(
  transaction: TransactionClient,
  vehicleId: string,
  scope: SetVehicleSpecInput["scope"],
  key: string,
) {
  return transaction.vehicleSpecification.findUnique({
    where: { vehicleId_scope_key: { vehicleId, scope, key } },
    select: {
      id: true,
      versions: {
        select: latestVersionSelect,
        orderBy: { versionNumber: "desc" },
        take: 1,
      },
    },
  });
}

async function customKeyExists(
  transaction: TransactionClient,
  vehicleId: string,
  key: string,
): Promise<boolean> {
  const existing = await transaction.vehicleSpecification.findFirst({
    where: { vehicleId, key },
    select: { id: true },
  });

  return existing !== null;
}

export function mapVersionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new VehicleSpecError("VERSION_CONFLICT");
  }

  throw error;
}

/**
 * Appends one specification version inside the caller's transaction, after
 * the caller has locked session, user and vehicle and checked that the actor
 * may edit specifications. Used by modification projects (M9) so a
 * configuration change and its project link commit together.
 */
export async function writeVehicleSpecLocked(
  transaction: TransactionClient,
  target: {
    actorUserId: string;
    ipAddress: string | null;
    vehicle: {
      id: string;
      powertrain: Parameters<typeof isSpecApplicableToPowertrain>[1];
    };
    input: SetVehicleSpecInput;
    auditMetadata?: Record<string, unknown>;
  },
): Promise<{ key: string; versionNumber: number; versionId: string }> {
  const { input, vehicle } = target;
  let key = input.key;

  if (key === NEW_CUSTOM_SPEC_KEY) {
    key = `custom.${randomBytes(6).toString("hex")}`;
  } else if (key.startsWith("custom.")) {
    // An existing custom key may only be reused for this vehicle.
    if (!(await customKeyExists(transaction, vehicle.id, key))) {
      throw new VehicleSpecError("SPEC_NOT_FOUND");
    }
  } else {
    const definition = getVehicleSpecDefinition(key);

    if (
      !definition ||
      !isSpecApplicableToPowertrain(definition, vehicle.powertrain)
    ) {
      throw new VehicleSpecError("SPEC_NOT_APPLICABLE");
    }
  }

  const existing = await findSpecWithLatestVersion(
    transaction,
    vehicle.id,
    input.scope,
    key,
  );
  const latest = existing?.versions[0] ?? null;

  if (
    latest &&
    !latest.isRemoved &&
    latest.value === input.value &&
    latest.unit === input.unit &&
    latest.customLabel === input.customLabel &&
    latest.source === input.source &&
    latest.sourceNote === input.sourceNote &&
    latest.confirmation === input.confirmation
  ) {
    throw new VehicleSpecError("NO_CHANGES");
  }

  let specificationId = existing?.id ?? null;

  if (!specificationId) {
    const count = await transaction.vehicleSpecification.count({
      where: { vehicleId: vehicle.id, scope: input.scope },
    });

    if (count >= MAX_SPECS_PER_SCOPE) {
      throw new VehicleSpecError("TOO_MANY_SPECS");
    }

    const created = await transaction.vehicleSpecification.create({
      data: {
        vehicleId: vehicle.id,
        scope: input.scope,
        key,
        createdByUserId: target.actorUserId,
      },
      select: { id: true },
    });
    specificationId = created.id;
  }

  const versionNumber = (latest?.versionNumber ?? 0) + 1;

  const version = await transaction.vehicleSpecificationVersion.create({
    data: {
      specificationId,
      versionNumber,
      value: input.value,
      unit: input.unit,
      customLabel: input.customLabel,
      source: input.source,
      sourceNote: input.sourceNote,
      confirmation: input.confirmation,
      isRemoved: false,
      reason: input.reason,
      createdByUserId: target.actorUserId,
    },
    select: { id: true },
  });
  await appendAuditLog(
    {
      actorUserId: target.actorUserId,
      action: AuditAction.VEHICLE_SPEC_CHANGED,
      targetType: "VehicleSpecification",
      targetId: specificationId,
      metadata: {
        vehicleId: vehicle.id,
        scope: input.scope,
        key,
        versionNumber,
        change: "SET",
        ...target.auditMetadata,
      },
      ipAddress: target.ipAddress,
    },
    transaction,
  );

  return { key, versionNumber, versionId: version.id };
}

export async function setVehicleSpecification(
  actor: VehicleSpecMutationContext,
  vehicleId: string,
  input: SetVehicleSpecInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndRequireSpecEditor(
        transaction,
        actor,
        vehicleId,
      );
      const written = await writeVehicleSpecLocked(transaction, {
        actorUserId: current.actor.id,
        ipAddress: actor.ipAddress,
        vehicle: current.vehicle,
        input,
      });

      return { key: written.key, versionNumber: written.versionNumber };
    });
  } catch (error) {
    mapVersionConflict(error);
  }
}

export async function removeVehicleSpecification(
  actor: VehicleSpecMutationContext,
  vehicleId: string,
  input: RemoveVehicleSpecInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndRequireSpecEditor(
        transaction,
        actor,
        vehicleId,
      );
      const existing = await findSpecWithLatestVersion(
        transaction,
        current.vehicle.id,
        input.scope,
        input.key,
      );
      const latest = existing?.versions[0] ?? null;

      if (!existing || !latest) {
        throw new VehicleSpecError("SPEC_NOT_FOUND");
      }

      if (latest.isRemoved) {
        throw new VehicleSpecError("NO_CHANGES");
      }

      const versionNumber = latest.versionNumber + 1;

      await transaction.vehicleSpecificationVersion.create({
        data: {
          specificationId: existing.id,
          versionNumber,
          value: null,
          unit: null,
          customLabel: latest.customLabel,
          source: latest.source,
          sourceNote: null,
          confirmation: latest.confirmation,
          isRemoved: true,
          reason: input.reason,
          createdByUserId: current.actor.id,
        },
      });
      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.VEHICLE_SPEC_CHANGED,
          targetType: "VehicleSpecification",
          targetId: existing.id,
          metadata: {
            vehicleId: current.vehicle.id,
            scope: input.scope,
            key: input.key,
            versionNumber,
            change: "REMOVE",
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return { versionNumber };
    });
  } catch (error) {
    mapVersionConflict(error);
  }
}
