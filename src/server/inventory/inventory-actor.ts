import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { lockSessionRow, lockUserRow } from "@/server/db/row-locks";
import {
  lockKnowledgeActor,
  type KnowledgeActorSnapshot,
} from "@/server/knowledge/knowledge-actor";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import type { RequestContext } from "@/server/auth/request-context";

import { InventoryError, type InventoryErrorCode } from "./inventory-errors";

export type InventoryMutationContext = KnowledgeActorSnapshot & RequestContext;

type Tx = Prisma.TransactionClient;

/**
 * Stock writes run at READ COMMITTED: after waiting for the part's row lock
 * a transaction must see what the previous one committed (stock on hand,
 * earlier returns, an operation with the same idempotency key).
 */
export const INVENTORY_TRANSACTION_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  maxWait: 10_000,
  timeout: 20_000,
} as const;

const SHARED_CODES = new Set<InventoryErrorCode>([
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "VEHICLE_NOT_FOUND",
  "VEHICLE_ARCHIVED",
]);

/**
 * Session → user (→ vehicle → vehicle access) in the project's lock order.
 * Household inventory needs only a valid active user; anything tied to a
 * vehicle also needs the usual vehicle ACL (unauthorised vehicles look
 * missing).
 */
export async function lockInventoryActor(
  transaction: Tx,
  actor: KnowledgeActorSnapshot,
  options: {
    adminOnly: boolean;
    vehicleId: string | null;
    requireActiveVehicle: boolean;
  },
) {
  if (options.vehicleId) {
    try {
      const { user, vehicle } = await lockKnowledgeActor(
        transaction,
        actor,
        options.vehicleId,
        {
          adminOnly: options.adminOnly,
          requireActiveVehicle: options.requireActiveVehicle,
        },
      );
      return { user, vehicle };
    } catch (error) {
      if (
        error instanceof KnowledgeError &&
        SHARED_CODES.has(error.code as InventoryErrorCode)
      ) {
        throw new InventoryError(error.code as InventoryErrorCode);
      }
      throw error;
    }
  }

  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);

  const [session, user] = await Promise.all([
    transaction.session.findUnique({
      where: { id: actor.sessionId },
      select: { userId: true, revokedAt: true, expiresAt: true },
    }),
    transaction.user.findUnique({
      where: { id: actor.userId },
      select: { id: true, role: true, status: true, mustChangePassword: true },
    }),
  ]);

  if (
    !session ||
    session.userId !== actor.userId ||
    session.revokedAt !== null ||
    session.expiresAt <= new Date()
  ) {
    throw new InventoryError("UNAUTHENTICATED");
  }

  if (!user || user.status !== "ACTIVE" || user.mustChangePassword) {
    throw new InventoryError("FORBIDDEN");
  }

  if (options.adminOnly && user.role !== "SUPER_ADMIN") {
    throw new InventoryError("FORBIDDEN");
  }

  return { user, vehicle: null };
}

/** Serialises every stock change of one part. */
export async function lockPartRow(transaction: Tx, partId: string) {
  const rows = await transaction.$queryRaw<
    Array<{ id: string; isArchived: number | boolean }>
  >`
    SELECT \`id\`, \`isArchived\` FROM \`Part\` WHERE \`id\` = ${partId} FOR UPDATE
  `;

  const row = rows[0];
  if (!row) throw new InventoryError("NOT_FOUND");
  return { id: row.id, isArchived: Boolean(row.isArchived) };
}

export type LockedBatch = {
  id: string;
  onHand: string;
  quantityReceived: string;
  unitCost: string | null;
  purchaseLineId: string | null;
  openedOn: string | null;
};

/**
 * All batches of a part, locked, in FIFO order (received date, creation
 * time, id). Decimals come back as strings so no float ever touches stock.
 */
export async function lockPartBatches(
  transaction: Tx,
  partId: string,
): Promise<LockedBatch[]> {
  const rows = await transaction.$queryRaw<
    Array<{
      id: string;
      onHand: string;
      quantityReceived: string;
      unitCost: string | null;
      purchaseLineId: string | null;
      openedOn: string | null;
    }>
  >`
    SELECT
      \`id\`,
      CAST(\`onHand\` AS CHAR) AS \`onHand\`,
      CAST(\`quantityReceived\` AS CHAR) AS \`quantityReceived\`,
      CAST(\`unitCost\` AS CHAR) AS \`unitCost\`,
      \`purchaseLineId\`,
      CAST(\`openedOn\` AS CHAR) AS \`openedOn\`
    FROM \`InventoryBatch\`
    WHERE \`partId\` = ${partId}
    ORDER BY \`receivedOn\` ASC, \`createdAt\` ASC, \`id\` ASC
    FOR UPDATE
  `;

  return rows.map((row) => ({
    id: row.id,
    onHand: String(row.onHand),
    quantityReceived: String(row.quantityReceived),
    unitCost: row.unitCost === null ? null : String(row.unitCost),
    purchaseLineId: row.purchaseLineId,
    openedOn: row.openedOn === null ? null : String(row.openedOn),
  }));
}
