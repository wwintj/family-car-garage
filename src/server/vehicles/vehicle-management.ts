import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockSessionRow,
  lockUserRow,
  lockUserRows,
  lockVehicleRow,
} from "@/server/db/row-locks";

import {
  VehicleManagementError,
  type VehicleNoChangesKind,
} from "./vehicle-management-errors";
import {
  calculateVehicleAccessChanges,
  canManageVehicles,
} from "./vehicle-management-policy";
import type {
  CreateVehicleInput,
  PatchVehicleInput,
} from "./vehicle-management-validation";

export type VehicleActorSnapshot = {
  userId: string;
  sessionId: string;
};

type VehicleMutationContext = VehicleActorSnapshot & RequestContext;
type TransactionClient = Prisma.TransactionClient;

const actorSelect = {
  id: true,
  role: true,
  status: true,
  mustChangePassword: true,
} satisfies Prisma.UserSelect;

const mutableVehicleSelect = {
  id: true,
  name: true,
  brand: true,
  model: true,
  modelYear: true,
  licensePlate: true,
  vin: true,
  color: true,
  purchaseDate: true,
  notes: true,
  status: true,
} satisfies Prisma.VehicleSelect;

function toDatabaseDate(value: string | null): Date | null {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

function toDateInput(value: Date | null): string | null {
  return value ? value.toISOString().slice(0, 10) : null;
}

function throwNoChanges(kind: VehicleNoChangesKind): never {
  throw new VehicleManagementError("NO_CHANGES", kind);
}

function mapUniqueVehicleIdentifierError(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new VehicleManagementError("VEHICLE_IDENTIFIER_EXISTS");
  }

  throw error;
}

async function requireTransactionVehicleAdmin(
  transaction: TransactionClient,
  actor: VehicleActorSnapshot,
  vehicleId?: string,
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);

  if (vehicleId) {
    await lockVehicleRow(transaction, vehicleId);
  }

  const [currentSession, currentActor] = await Promise.all([
    transaction.session.findUnique({
      where: { id: actor.sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
      },
    }),
    transaction.user.findUnique({
      where: { id: actor.userId },
      select: actorSelect,
    }),
  ]);
  const now = new Date();

  if (
    !currentSession ||
    currentSession.userId !== actor.userId ||
    currentSession.revokedAt !== null ||
    currentSession.expiresAt <= now
  ) {
    throw new VehicleManagementError("UNAUTHENTICATED");
  }

  if (!currentActor || !canManageVehicles(currentActor)) {
    throw new VehicleManagementError("FORBIDDEN");
  }

  const vehicle = vehicleId
    ? await transaction.vehicle.findUnique({
        where: { id: vehicleId },
        select: mutableVehicleSelect,
      })
    : null;

  if (vehicleId && !vehicle) {
    throw new VehicleManagementError("VEHICLE_NOT_FOUND");
  }

  return {
    actor: currentActor,
    vehicle,
  };
}

export async function createVehicle(
  actor: VehicleMutationContext,
  input: CreateVehicleInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const { actor: currentActor } = await requireTransactionVehicleAdmin(
        transaction,
        actor,
      );
      const vehicle = await transaction.vehicle.create({
        data: {
          name: input.name,
          brand: input.brand,
          model: input.model,
          modelYear: input.modelYear,
          licensePlate: input.licensePlate,
          vin: input.vin,
          powertrain: input.powertrain,
          color: input.color,
          purchaseDate: toDatabaseDate(input.purchaseDate),
          notes: input.notes,
          status: "ACTIVE",
          archivedAt: null,
        },
        select: {
          id: true,
        },
      });

      await appendAuditLog(
        {
          actorUserId: currentActor.id,
          action: AuditAction.VEHICLE_CREATED,
          targetType: "Vehicle",
          targetId: vehicle.id,
          metadata: {
            name: input.name,
            brand: input.brand,
            model: input.model,
            powertrain: input.powertrain,
            status: "ACTIVE",
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return vehicle;
    });
  } catch (error) {
    mapUniqueVehicleIdentifierError(error);
  }
}

export async function updateVehicleProfile(
  actor: VehicleMutationContext,
  vehicleId: string,
  input: Extract<PatchVehicleInput, { action: "update-profile" }>,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const { actor: currentActor, vehicle } =
        await requireTransactionVehicleAdmin(transaction, actor, vehicleId);

      if (!vehicle) {
        throw new VehicleManagementError("VEHICLE_NOT_FOUND");
      }

      const changedFields: string[] = [];
      const comparisons = {
        name: [vehicle.name, input.name],
        brand: [vehicle.brand, input.brand],
        model: [vehicle.model, input.model],
        modelYear: [vehicle.modelYear, input.modelYear],
        licensePlate: [vehicle.licensePlate, input.licensePlate],
        vin: [vehicle.vin, input.vin],
        color: [vehicle.color, input.color],
        purchaseDate: [toDateInput(vehicle.purchaseDate), input.purchaseDate],
        notes: [vehicle.notes, input.notes],
      } as const;

      for (const [field, [previousValue, nextValue]] of Object.entries(
        comparisons,
      )) {
        if (previousValue !== nextValue) {
          changedFields.push(field);
        }
      }

      if (changedFields.length === 0) {
        throwNoChanges("profile");
      }

      await transaction.vehicle.update({
        where: { id: vehicle.id },
        data: {
          name: input.name,
          brand: input.brand,
          model: input.model,
          modelYear: input.modelYear,
          licensePlate: input.licensePlate,
          vin: input.vin,
          color: input.color,
          purchaseDate: toDatabaseDate(input.purchaseDate),
          notes: input.notes,
        },
      });
      await appendAuditLog(
        {
          actorUserId: currentActor.id,
          action: AuditAction.VEHICLE_UPDATED,
          targetType: "Vehicle",
          targetId: vehicle.id,
          metadata: {
            changedFields,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );
    });
  } catch (error) {
    mapUniqueVehicleIdentifierError(error);
  }
}

export async function setVehicleStatus(
  actor: VehicleMutationContext,
  vehicleId: string,
  input: Extract<PatchVehicleInput, { action: "set-status" }>,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const { actor: currentActor, vehicle } =
      await requireTransactionVehicleAdmin(transaction, actor, vehicleId);

    if (!vehicle) {
      throw new VehicleManagementError("VEHICLE_NOT_FOUND");
    }

    if (vehicle.status === input.status) {
      throwNoChanges("status");
    }

    await transaction.vehicle.update({
      where: { id: vehicle.id },
      data: {
        status: input.status,
        archivedAt: input.status === "ARCHIVED" ? new Date() : null,
      },
    });
    await appendAuditLog(
      {
        actorUserId: currentActor.id,
        action: AuditAction.VEHICLE_STATUS_CHANGED,
        targetType: "Vehicle",
        targetId: vehicle.id,
        metadata: {
          previousStatus: vehicle.status,
          newStatus: input.status,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return {
      status: input.status,
    };
  });
}

export async function setVehicleAccess(
  actor: VehicleMutationContext,
  vehicleId: string,
  input: Extract<PatchVehicleInput, { action: "set-access" }>,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const { actor: currentActor, vehicle } =
      await requireTransactionVehicleAdmin(transaction, actor, vehicleId);

    if (!vehicle) {
      throw new VehicleManagementError("VEHICLE_NOT_FOUND");
    }

    const currentAccess = await transaction.vehicleAccess.findMany({
      where: { vehicleId: vehicle.id },
      select: {
        userId: true,
      },
    });
    const currentUserIds = currentAccess.map((access) => access.userId);
    const affectedUserIds = [...new Set([...currentUserIds, ...input.userIds])];

    await lockUserRows(transaction, affectedUserIds);

    const requestedUsers = await transaction.user.findMany({
      where: {
        id: {
          in: input.userIds,
        },
      },
      select: {
        id: true,
        role: true,
      },
    });

    if (
      requestedUsers.length !== input.userIds.length ||
      requestedUsers.some((user) => user.role === "SUPER_ADMIN")
    ) {
      throw new VehicleManagementError("INVALID_ACCESS");
    }

    const { grantedUserIds, revokedUserIds } = calculateVehicleAccessChanges(
      currentUserIds,
      input.userIds,
    );

    if (grantedUserIds.length === 0 && revokedUserIds.length === 0) {
      throwNoChanges("access");
    }

    if (grantedUserIds.length > 0) {
      await transaction.vehicleAccess.createMany({
        data: grantedUserIds.map((userId) => ({
          vehicleId: vehicle.id,
          userId,
        })),
      });
    }

    if (revokedUserIds.length > 0) {
      await transaction.vehicleAccess.deleteMany({
        where: {
          vehicleId: vehicle.id,
          userId: {
            in: revokedUserIds,
          },
        },
      });
    }

    for (const userId of grantedUserIds) {
      await appendAuditLog(
        {
          actorUserId: currentActor.id,
          action: AuditAction.VEHICLE_ACCESS_GRANTED,
          targetType: "VehicleAccess",
          targetId: vehicle.id,
          metadata: {
            userId,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );
    }

    for (const userId of revokedUserIds) {
      await appendAuditLog(
        {
          actorUserId: currentActor.id,
          action: AuditAction.VEHICLE_ACCESS_REVOKED,
          targetType: "VehicleAccess",
          targetId: vehicle.id,
          metadata: {
            userId,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );
    }

    return {
      grantedCount: grantedUserIds.length,
      revokedCount: revokedUserIds.length,
    };
  });
}
