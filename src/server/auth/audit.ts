import "server-only";

import type { AuditAction, Prisma } from "@/generated/prisma/client";

import { sanitizeAuditMetadata } from "@/server/auth/audit-metadata";
import { getPrismaClient } from "@/server/db/prisma";

type AuditWriter = Pick<Prisma.TransactionClient, "auditLog">;

type AppendAuditLogInput = {
  actorUserId?: string | null;
  action: AuditAction;
  targetType: string;
  targetId?: string | null;
  metadata?: unknown;
  ipAddress?: string | null;
};

export class AuditLogValidationError extends Error {
  readonly code = "INVALID_AUDIT_TARGET";

  constructor(field: "targetType" | "targetId") {
    super(`Audit log ${field} must contain between 1 and 64 characters`);
    this.name = "AuditLogValidationError";
  }
}

function validateTargetField(
  value: string,
  field: "targetType" | "targetId",
): string {
  const length = Array.from(value).length;

  if (length < 1 || length > 64) {
    throw new AuditLogValidationError(field);
  }

  return value;
}

export async function appendAuditLog(
  input: AppendAuditLogInput,
  client: AuditWriter = getPrismaClient(),
) {
  const targetType = validateTargetField(input.targetType, "targetType");
  const targetId =
    input.targetId === undefined || input.targetId === null
      ? null
      : validateTargetField(input.targetId, "targetId");

  return client.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      targetType,
      targetId,
      metadata: sanitizeAuditMetadata(input.metadata),
      ipAddress: input.ipAddress ?? null,
    },
  });
}
