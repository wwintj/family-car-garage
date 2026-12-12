import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import {
  lockKnowledgeActor,
  type KnowledgeActorSnapshot,
} from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import type { RequestContext } from "@/server/auth/request-context";

import {
  MaintenanceError,
  type MaintenanceErrorCode,
} from "./maintenance-errors";

export type MaintenanceMutationContext = KnowledgeActorSnapshot &
  RequestContext;

export type MaintenanceViewer = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export function isMaintenanceAdmin(viewer: MaintenanceViewer): boolean {
  return (
    viewer.role === "SUPER_ADMIN" &&
    viewer.status === "ACTIVE" &&
    !viewer.mustChangePassword
  );
}

const SHARED_CODES = new Set<MaintenanceErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

/**
 * Same session, user, vehicle and ACL checks (and lock order) as the
 * knowledge base: one access rule for every vehicle-scoped feature.
 */
export async function lockMaintenanceActor(
  transaction: Prisma.TransactionClient,
  actor: KnowledgeActorSnapshot,
  vehicleId: string,
  options: { adminOnly: boolean; requireActiveVehicle: boolean },
) {
  try {
    return await lockKnowledgeActor(transaction, actor, vehicleId, options);
  } catch (error) {
    if (
      error instanceof KnowledgeError &&
      SHARED_CODES.has(error.code as MaintenanceErrorCode)
    ) {
      throw new MaintenanceError(error.code as MaintenanceErrorCode);
    }

    throw error;
  }
}
