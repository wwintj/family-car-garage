import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { RequestContext } from "@/server/auth/request-context";
import {
  lockSessionRow,
  lockUserRow,
  lockVehicleAccessRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import { KnowledgeError } from "./knowledge-errors";

export type KnowledgeActorSnapshot = {
  userId: string;
  sessionId: string;
};

export type KnowledgeMutationContext = KnowledgeActorSnapshot & RequestContext;

export type KnowledgeViewer = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

type TransactionClient = Prisma.TransactionClient;

export function isKnowledgeAdmin(viewer: KnowledgeViewer): boolean {
  return (
    viewer.role === "SUPER_ADMIN" &&
    viewer.status === "ACTIVE" &&
    !viewer.mustChangePassword
  );
}

/** Same rule as the vehicle ACL: super admins see every vehicle. */
export function knowledgeVehicleWhere(
  viewer: Pick<KnowledgeViewer, "id" | "role">,
) {
  return viewer.role === "SUPER_ADMIN"
    ? {}
    : { accessGrants: { some: { userId: viewer.id } } };
}

/**
 * Locks session, user and vehicle (in the project's lock order) and checks
 * that the actor may act on this vehicle. Unauthorised vehicles look missing.
 */
export async function lockKnowledgeActor(
  transaction: TransactionClient,
  actor: KnowledgeActorSnapshot,
  vehicleId: string,
  options: { adminOnly: boolean; requireActiveVehicle: boolean },
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);
  await lockVehicleRow(transaction, vehicleId);

  const [session, user, vehicle] = await Promise.all([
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
      select: { id: true, name: true, status: true },
    }),
  ]);

  if (
    !session ||
    session.userId !== actor.userId ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  ) {
    throw new KnowledgeError("UNAUTHENTICATED");
  }

  if (!user || user.status !== "ACTIVE" || user.mustChangePassword) {
    throw new KnowledgeError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new KnowledgeError("VEHICLE_NOT_FOUND");
  }

  if (user.role !== "SUPER_ADMIN") {
    await lockVehicleAccessRow(transaction, vehicle.id, user.id);
    const access = await transaction.vehicleAccess.findUnique({
      where: { vehicleId_userId: { vehicleId: vehicle.id, userId: user.id } },
      select: { id: true },
    });

    if (!access) {
      throw new KnowledgeError("VEHICLE_NOT_FOUND");
    }
  }

  if (options.adminOnly && user.role !== "SUPER_ADMIN") {
    throw new KnowledgeError("FORBIDDEN");
  }

  if (options.requireActiveVehicle && vehicle.status !== "ACTIVE") {
    throw new KnowledgeError("VEHICLE_ARCHIVED");
  }

  return { user, vehicle };
}

/** Read-only access check, used before streaming an upload to disk. */
export async function canViewerAccessVehicle(
  client: Pick<Prisma.TransactionClient, "vehicle">,
  viewer: Pick<KnowledgeViewer, "id" | "role">,
  vehicleId: string,
): Promise<boolean> {
  const vehicle = await client.vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true },
  });

  return vehicle !== null;
}
