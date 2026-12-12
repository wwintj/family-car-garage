import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import type { AuditAction } from "@/generated/prisma/client";
import {
  lockInventoryActor,
  type InventoryMutationContext,
} from "@/server/inventory/inventory-actor";
import { InventoryError } from "@/server/inventory/inventory-errors";

import { FinanceError, type FinanceErrorCode } from "./finance-errors";

export type FinanceMutationContext = InventoryMutationContext;
type Tx = Prisma.TransactionClient;

const SHARED = new Set<FinanceErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

/** Session → user (→ vehicle → access), the project's lock order. */
export async function lockFinanceActor(
  tx: Tx,
  actor: FinanceMutationContext,
  options: {
    adminOnly: boolean;
    vehicleId: string | null;
    requireActiveVehicle: boolean;
  },
) {
  try {
    return await lockInventoryActor(tx, actor, options);
  } catch (error) {
    if (
      error instanceof InventoryError &&
      SHARED.has(error.code as FinanceErrorCode)
    ) {
      throw new FinanceError(error.code as FinanceErrorCode);
    }
    throw error;
  }
}

export function financeAudit(
  tx: Tx,
  actor: FinanceMutationContext,
  action: AuditAction,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  return appendAuditLog(
    {
      actorUserId: actor.userId,
      action,
      targetType,
      targetId,
      metadata,
      ipAddress: actor.ipAddress,
    },
    tx,
  );
}
