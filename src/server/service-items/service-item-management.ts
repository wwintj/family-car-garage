import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockLatestServiceItemVersionRow,
  lockServiceItemRow,
  lockServiceRecordRow,
  lockSessionRow,
  lockUserRow,
  lockVehicleAccessRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import { ServiceItemError } from "./service-item-errors";
import {
  calculateChangedServiceItemFields,
  canCorrectServiceItem,
  canCreateServiceItem,
  type ComparableServiceItemSnapshot,
} from "./service-item-policy";
import type {
  CorrectServiceItemInput,
  CreateServiceItemInput,
} from "./service-item-validation";

export type ServiceItemActorSnapshot = {
  userId: string;
  sessionId: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

type ServiceItemMutationContext = ServiceItemActorSnapshot & RequestContext;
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
  category: true,
  name: true,
  quantity: true,
  unit: true,
  totalCost: true,
  source: true,
  brand: true,
  modelNumber: true,
  partNumber: true,
  supplierName: true,
  purchaseUrl: true,
  notes: true,
} satisfies Prisma.ServiceItemVersionSelect;

function toSnapshot(
  input: CreateServiceItemInput | CorrectServiceItemInput,
): ComparableServiceItemSnapshot {
  return {
    category: input.category,
    name: input.name,
    quantity: new Prisma.Decimal(input.quantity),
    unit: input.unit,
    totalCost:
      input.totalCost === null ? null : new Prisma.Decimal(input.totalCost),
    source: input.source,
    brand: input.brand,
    modelNumber: input.modelNumber,
    partNumber: input.partNumber,
    supplierName: input.supplierName,
    purchaseUrl: input.purchaseUrl,
    notes: input.notes,
  };
}

function versionCreateData(
  input: CreateServiceItemInput | CorrectServiceItemInput,
  createdByUserId: string,
  correctionReason: string | null,
) {
  return {
    ...toSnapshot(input),
    createdByUserId,
    correctionReason,
  };
}

async function lockAndReadBaseState(
  transaction: TransactionClient,
  actor: ServiceItemActorSnapshot,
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
    throw new ServiceItemError("UNAUTHENTICATED");
  }

  if (
    !currentActor ||
    currentActor.status !== "ACTIVE" ||
    currentActor.mustChangePassword
  ) {
    throw new ServiceItemError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new ServiceItemError("RESOURCE_NOT_FOUND");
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
        vehicleId_userId: { vehicleId: vehicle.id, userId: actor.id },
      },
      select: { id: true },
    });

    if (!access) {
      throw new ServiceItemError("RESOURCE_NOT_FOUND");
    }

    hasVehicleAccess = true;
  }

  if (vehicle.status !== "ACTIVE") {
    throw new ServiceItemError("VEHICLE_ARCHIVED");
  }

  if (!canCreateServiceItem(actor, vehicle, hasVehicleAccess)) {
    throw new ServiceItemError("FORBIDDEN");
  }
}

function mapVersionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new ServiceItemError("VERSION_CONFLICT");
  }

  throw error;
}

/**
 * Writes a new item (version 1 and audit) inside the caller's transaction,
 * after access to the vehicle and record has been checked under lock.
 * Used by work orders (M8).
 */
export async function writeServiceItemLocked(
  transaction: TransactionClient,
  target: {
    actorUserId: string;
    ipAddress: string | null;
    vehicleId: string;
    serviceRecordId: string;
    input: CreateServiceItemInput;
  },
) {
  const item = await transaction.serviceItem.create({
    data: {
      serviceRecordId: target.serviceRecordId,
      createdByUserId: target.actorUserId,
    },
    select: { id: true },
  });

  await transaction.serviceItemVersion.create({
    data: {
      serviceItemId: item.id,
      versionNumber: 1,
      ...versionCreateData(target.input, target.actorUserId, null),
    },
  });
  await appendAuditLog(
    {
      actorUserId: target.actorUserId,
      action: AuditAction.SERVICE_ITEM_CREATED,
      targetType: "SERVICE_ITEM",
      targetId: item.id,
      metadata: {
        vehicleId: target.vehicleId,
        serviceRecordId: target.serviceRecordId,
        itemCategory: target.input.category,
        versionNumber: 1,
      },
      ipAddress: target.ipAddress,
    },
    transaction,
  );

  return item;
}

export async function createServiceItem(
  actor: ServiceItemMutationContext,
  vehicleId: string,
  serviceRecordId: string,
  input: CreateServiceItemInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const current = await lockAndReadBaseState(transaction, actor, vehicleId);
    await requireCreateAccess(transaction, current.actor, current.vehicle);
    await lockServiceRecordRow(transaction, serviceRecordId);

    const serviceRecord = await transaction.serviceRecord.findFirst({
      where: { id: serviceRecordId, vehicleId: current.vehicle.id },
      select: { id: true },
    });

    if (!serviceRecord) {
      throw new ServiceItemError("RESOURCE_NOT_FOUND");
    }

    return writeServiceItemLocked(transaction, {
      actorUserId: current.actor.id,
      ipAddress: actor.ipAddress,
      vehicleId: current.vehicle.id,
      serviceRecordId: serviceRecord.id,
      input,
    });
  });
}

export async function correctServiceItem(
  actor: ServiceItemMutationContext,
  vehicleId: string,
  serviceRecordId: string,
  itemId: string,
  input: CorrectServiceItemInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndReadBaseState(transaction, actor, vehicleId);

      if (!canCorrectServiceItem(current.actor, current.vehicle)) {
        throw new ServiceItemError("FORBIDDEN");
      }

      await lockServiceRecordRow(transaction, serviceRecordId);
      const serviceRecord = await transaction.serviceRecord.findFirst({
        where: { id: serviceRecordId, vehicleId: current.vehicle.id },
        select: { id: true },
      });

      if (!serviceRecord) {
        throw new ServiceItemError("RESOURCE_NOT_FOUND");
      }

      await lockServiceItemRow(transaction, itemId);
      const item = await transaction.serviceItem.findFirst({
        where: { id: itemId, serviceRecordId: serviceRecord.id },
        select: { id: true },
      });

      if (!item) {
        throw new ServiceItemError("RESOURCE_NOT_FOUND");
      }

      await lockLatestServiceItemVersionRow(transaction, item.id);
      const latestVersion = await transaction.serviceItemVersion.findFirst({
        where: { serviceItemId: item.id },
        select: { versionNumber: true, ...versionSnapshotSelect },
        orderBy: { versionNumber: "desc" },
      });

      if (!latestVersion) {
        throw new ServiceItemError("RESOURCE_NOT_FOUND");
      }

      const nextSnapshot = toSnapshot(input);
      const changedFields = calculateChangedServiceItemFields(
        latestVersion,
        nextSnapshot,
      );

      if (changedFields.length === 0) {
        throw new ServiceItemError("NO_CHANGES");
      }

      const versionNumber = latestVersion.versionNumber + 1;
      await transaction.serviceItemVersion.create({
        data: {
          serviceItemId: item.id,
          versionNumber,
          ...versionCreateData(input, current.actor.id, input.correctionReason),
        },
      });
      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.SERVICE_ITEM_CORRECTED,
          targetType: "SERVICE_ITEM",
          targetId: item.id,
          metadata: {
            vehicleId: current.vehicle.id,
            serviceRecordId: serviceRecord.id,
            itemCategory: input.category,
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
