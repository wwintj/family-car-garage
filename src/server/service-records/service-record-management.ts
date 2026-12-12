import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockLatestServiceRecordVersionRow,
  lockServiceRecordRow,
  lockSessionRow,
  lockUserRow,
  lockVehicleAccessRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import { ServiceRecordError } from "./service-record-errors";
import {
  calculateChangedServiceFields,
  canCorrectServiceRecord,
  canCreateServiceRecord,
  type ComparableServiceSnapshot,
} from "./service-record-policy";
import type {
  CorrectServiceRecordInput,
  CreateServiceRecordInput,
} from "./service-record-validation";

export type ServiceActorSnapshot = {
  userId: string;
  sessionId: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

type ServiceMutationContext = ServiceActorSnapshot & RequestContext;
type TransactionClient = Prisma.TransactionClient;

const actorSelect = {
  id: true,
  role: true,
  status: true,
  mustChangePassword: true,
} satisfies Prisma.UserSelect;

const vehicleSelect = {
  id: true,
  status: true,
} satisfies Prisma.VehicleSelect;

const versionSnapshotSelect = {
  type: true,
  occurredAt: true,
  odometerKm: true,
  title: true,
  totalCost: true,
  providerName: true,
  locationName: true,
  description: true,
  notes: true,
} satisfies Prisma.ServiceRecordVersionSelect;

function toSnapshot(
  input: CreateServiceRecordInput | CorrectServiceRecordInput,
  occurredAt: Date,
): ComparableServiceSnapshot {
  return {
    type: input.type,
    occurredAt,
    odometerKm:
      input.odometerKm === null ? null : new Prisma.Decimal(input.odometerKm),
    title: input.title,
    totalCost: new Prisma.Decimal(input.totalCost),
    providerName: input.providerName,
    locationName: input.locationName,
    description: input.description,
    notes: input.notes,
  };
}

/** Version columns from validated input; work orders (M8) reuse it. */
export function versionCreateData(
  input: CreateServiceRecordInput | CorrectServiceRecordInput,
  createdByUserId: string,
  correctionReason: string | null,
  occurredAt: Date,
) {
  return {
    ...toSnapshot(input, occurredAt),
    createdByUserId,
    correctionReason,
  };
}

async function lockAndReadBaseState(
  transaction: TransactionClient,
  actor: ServiceActorSnapshot,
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
      select: actorSelect,
    }),
    transaction.vehicle.findUnique({
      where: { id: vehicleId },
      select: vehicleSelect,
    }),
  ]);
  const now = new Date();

  if (
    !currentSession ||
    currentSession.userId !== actor.userId ||
    currentSession.revokedAt !== null ||
    currentSession.expiresAt <= now
  ) {
    throw new ServiceRecordError("UNAUTHENTICATED");
  }

  if (
    !currentActor ||
    currentActor.status !== "ACTIVE" ||
    currentActor.mustChangePassword
  ) {
    throw new ServiceRecordError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new ServiceRecordError("VEHICLE_NOT_FOUND");
  }

  return { actor: currentActor, vehicle };
}

async function requireCreateAccess(
  transaction: TransactionClient,
  actor: Awaited<ReturnType<typeof lockAndReadBaseState>>["actor"],
  vehicle: Awaited<ReturnType<typeof lockAndReadBaseState>>["vehicle"],
) {
  let hasVehicleAccess = actor.role === "SUPER_ADMIN";

  if (actor.role !== "SUPER_ADMIN") {
    await lockVehicleAccessRow(transaction, vehicle.id, actor.id);
    const access = await transaction.vehicleAccess.findUnique({
      where: {
        vehicleId_userId: {
          vehicleId: vehicle.id,
          userId: actor.id,
        },
      },
      select: { id: true },
    });

    if (!access) {
      throw new ServiceRecordError("VEHICLE_NOT_FOUND");
    }

    hasVehicleAccess = true;
  }

  if (vehicle.status !== "ACTIVE") {
    throw new ServiceRecordError("VEHICLE_ARCHIVED");
  }

  if (!canCreateServiceRecord(actor, vehicle, hasVehicleAccess)) {
    throw new ServiceRecordError("FORBIDDEN");
  }
}

function mapVersionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new ServiceRecordError("VERSION_CONFLICT");
  }

  throw error;
}

export async function createServiceRecord(
  actor: ServiceMutationContext,
  vehicleId: string,
  input: CreateServiceRecordInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const current = await lockAndReadBaseState(transaction, actor, vehicleId);
    await requireCreateAccess(transaction, current.actor, current.vehicle);
    const occurredAt = input.occurredAt ?? new Date();

    const record = await transaction.serviceRecord.create({
      data: {
        vehicleId: current.vehicle.id,
        createdByUserId: current.actor.id,
      },
      select: { id: true },
    });

    await transaction.serviceRecordVersion.create({
      data: {
        serviceRecordId: record.id,
        versionNumber: 1,
        ...versionCreateData(input, current.actor.id, null, occurredAt),
      },
    });
    await appendAuditLog(
      {
        actorUserId: current.actor.id,
        action: AuditAction.SERVICE_RECORD_CREATED,
        targetType: "SERVICE_RECORD",
        targetId: record.id,
        metadata: {
          vehicleId: current.vehicle.id,
          recordType: input.type,
          versionNumber: 1,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return record;
  });
}

export async function correctServiceRecord(
  actor: ServiceMutationContext,
  vehicleId: string,
  recordId: string,
  input: CorrectServiceRecordInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndReadBaseState(transaction, actor, vehicleId);

      if (!canCorrectServiceRecord(current.actor, current.vehicle)) {
        throw new ServiceRecordError("FORBIDDEN");
      }

      await lockServiceRecordRow(transaction, recordId);
      const record = await transaction.serviceRecord.findFirst({
        where: { id: recordId, vehicleId: current.vehicle.id },
        select: { id: true },
      });

      if (!record) {
        throw new ServiceRecordError("RECORD_NOT_FOUND");
      }

      await lockLatestServiceRecordVersionRow(transaction, record.id);
      const latestVersion = await transaction.serviceRecordVersion.findFirst({
        where: { serviceRecordId: record.id },
        select: {
          versionNumber: true,
          ...versionSnapshotSelect,
        },
        orderBy: { versionNumber: "desc" },
      });

      if (!latestVersion) {
        throw new ServiceRecordError("RECORD_NOT_FOUND");
      }

      const nextSnapshot = toSnapshot(input, input.occurredAt);
      const changedFields = calculateChangedServiceFields(
        latestVersion,
        nextSnapshot,
      );

      if (changedFields.length === 0) {
        throw new ServiceRecordError("NO_CHANGES");
      }

      const versionNumber = latestVersion.versionNumber + 1;

      await transaction.serviceRecordVersion.create({
        data: {
          serviceRecordId: record.id,
          versionNumber,
          ...versionCreateData(
            input,
            current.actor.id,
            input.correctionReason,
            input.occurredAt,
          ),
        },
      });
      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.SERVICE_RECORD_CORRECTED,
          targetType: "SERVICE_RECORD",
          targetId: record.id,
          metadata: {
            vehicleId: current.vehicle.id,
            recordType: input.type,
            versionNumber,
            changedFields,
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
