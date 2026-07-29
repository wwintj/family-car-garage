import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { appendAuditLog } from "@/server/auth/audit";
import { hashPassword } from "@/server/auth/password";
import type { RequestContext } from "@/server/auth/request-context";
import { revokeAllSessions } from "@/server/auth/session";
import { getPrismaClient } from "@/server/db/prisma";
import { lockSessionRow, lockUserRows } from "@/server/db/row-locks";

import {
  UserManagementError,
  type NoChangesKind,
} from "./user-management-errors";
import {
  canChangeUserStatus,
  canCreateManagedRole,
  canPerformUserManagement,
  canResetUserPassword,
  canUpdateUserProfile,
} from "./user-management-policy";
import type {
  CreateUserInput,
  PatchUserInput,
  ResetUserPasswordInput,
} from "./user-management-validation";

export type AdminActorSnapshot = {
  userId: string;
  sessionId: string;
};

type AdminMutationContext = AdminActorSnapshot & RequestContext;
type TransactionClient = Prisma.TransactionClient;

const actorUserSelect = {
  id: true,
  role: true,
  status: true,
  mustChangePassword: true,
} satisfies Prisma.UserSelect;

const targetUserSelect = {
  id: true,
  displayName: true,
  role: true,
  status: true,
} satisfies Prisma.UserSelect;

async function requireTransactionAdmin(
  transaction: TransactionClient,
  actor: AdminActorSnapshot,
  targetUserId?: string,
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRows(
    transaction,
    targetUserId ? [actor.userId, targetUserId] : [actor.userId],
  );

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
      select: actorUserSelect,
    }),
  ]);
  const now = new Date();

  if (
    !currentSession ||
    currentSession.userId !== actor.userId ||
    currentSession.revokedAt !== null ||
    currentSession.expiresAt <= now
  ) {
    throw new UserManagementError("UNAUTHENTICATED");
  }

  if (!currentActor || !canPerformUserManagement(currentActor)) {
    throw new UserManagementError("FORBIDDEN");
  }

  return currentActor;
}

async function requireTargetUser(
  transaction: TransactionClient,
  targetUserId: string,
) {
  const target = await transaction.user.findUnique({
    where: { id: targetUserId },
    select: targetUserSelect,
  });

  if (!target) {
    throw new UserManagementError("USER_NOT_FOUND");
  }

  return target;
}

function throwTargetProtection(
  actorId: string,
  target: { id: string; role: string },
): never {
  if (target.id === actorId) {
    throw new UserManagementError("SELF_PROTECTED");
  }

  if (target.role === "SUPER_ADMIN") {
    throw new UserManagementError("SUPER_ADMIN_PROTECTED");
  }

  throw new UserManagementError("FORBIDDEN");
}

function throwNoChanges(kind: NoChangesKind): never {
  throw new UserManagementError("NO_CHANGES", kind);
}

async function appendSessionRevocationAudit(
  transaction: TransactionClient,
  input: {
    actorUserId: string;
    targetUserId: string;
    revokedCount: number;
    ipAddress: string | null;
  },
) {
  if (input.revokedCount < 1) {
    return;
  }

  await appendAuditLog(
    {
      actorUserId: input.actorUserId,
      action: AuditAction.SESSION_REVOKED,
      targetType: "UserSessions",
      targetId: input.targetUserId,
      metadata: {
        revokedCount: input.revokedCount,
      },
      ipAddress: input.ipAddress,
    },
    transaction,
  );
}

export async function createManagedUser(
  actor: AdminMutationContext,
  input: CreateUserInput,
) {
  const passwordHash = await hashPassword(input.password);
  const prisma = getPrismaClient();

  try {
    return await prisma.$transaction(async (transaction) => {
      const currentActor = await requireTransactionAdmin(transaction, actor);

      if (!canCreateManagedRole(input.role)) {
        throw new UserManagementError("FORBIDDEN");
      }

      const createdUser = await transaction.user.create({
        data: {
          username: input.username,
          displayName: input.displayName,
          passwordHash,
          role: input.role,
          status: input.status,
          mustChangePassword: true,
          failedLoginCount: 0,
          lockedUntil: null,
        },
        select: {
          id: true,
        },
      });

      await appendAuditLog(
        {
          actorUserId: currentActor.id,
          action: AuditAction.USER_CREATED,
          targetType: "User",
          targetId: createdUser.id,
          metadata: {
            username: input.username,
            role: input.role,
            status: input.status,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return createdUser;
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new UserManagementError("USERNAME_EXISTS");
    }

    throw error;
  }
}

export async function updateManagedUser(
  actor: AdminMutationContext,
  targetUserId: string,
  input: Extract<PatchUserInput, { action: "update-profile" }>,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const currentActor = await requireTransactionAdmin(
      transaction,
      actor,
      targetUserId,
    );
    const target = await requireTargetUser(transaction, targetUserId);

    if (!canUpdateUserProfile(currentActor, target, input.role !== undefined)) {
      throwTargetProtection(currentActor.id, target);
    }

    const changedFields: Array<"displayName" | "role"> = [];
    const roleChanged = input.role !== undefined && input.role !== target.role;

    if (input.displayName !== target.displayName) {
      changedFields.push("displayName");
    }

    if (roleChanged) {
      changedFields.push("role");
    }

    if (changedFields.length === 0) {
      throwNoChanges("profile");
    }

    await transaction.user.update({
      where: { id: target.id },
      data: {
        displayName: input.displayName,
        ...(input.role === undefined ? {} : { role: input.role }),
      },
    });
    await appendAuditLog(
      {
        actorUserId: currentActor.id,
        action: AuditAction.USER_UPDATED,
        targetType: "User",
        targetId: target.id,
        metadata: {
          changedFields,
          ...(roleChanged
            ? {
                previousRole: target.role,
                newRole: input.role,
              }
            : {}),
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
  });
}

export async function setManagedUserStatus(
  actor: AdminMutationContext,
  targetUserId: string,
  input: Extract<PatchUserInput, { action: "set-status" }>,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const currentActor = await requireTransactionAdmin(
      transaction,
      actor,
      targetUserId,
    );
    const target = await requireTargetUser(transaction, targetUserId);

    if (!canChangeUserStatus(currentActor, target)) {
      throwTargetProtection(currentActor.id, target);
    }

    if (target.status === input.status) {
      throwNoChanges("status");
    }

    await transaction.user.update({
      where: { id: target.id },
      data:
        input.status === "ACTIVE"
          ? {
              status: "ACTIVE",
              failedLoginCount: 0,
              lockedUntil: null,
            }
          : {
              status: "DISABLED",
            },
    });

    const revokedCount =
      input.status === "DISABLED"
        ? await revokeAllSessions(target.id, transaction)
        : 0;

    await appendAuditLog(
      {
        actorUserId: currentActor.id,
        action: AuditAction.USER_STATUS_CHANGED,
        targetType: "User",
        targetId: target.id,
        metadata: {
          previousStatus: target.status,
          newStatus: input.status,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
    await appendSessionRevocationAudit(transaction, {
      actorUserId: currentActor.id,
      targetUserId: target.id,
      revokedCount,
      ipAddress: actor.ipAddress,
    });

    return {
      revokedCount,
      status: input.status,
    };
  });
}

export async function resetManagedUserPassword(
  actor: AdminMutationContext,
  targetUserId: string,
  input: ResetUserPasswordInput,
) {
  const passwordHash = await hashPassword(input.password);

  return getPrismaClient().$transaction(async (transaction) => {
    const currentActor = await requireTransactionAdmin(
      transaction,
      actor,
      targetUserId,
    );
    const target = await requireTargetUser(transaction, targetUserId);

    if (!canResetUserPassword(currentActor, target)) {
      throwTargetProtection(currentActor.id, target);
    }

    await transaction.user.update({
      where: { id: target.id },
      data: {
        passwordHash,
        mustChangePassword: true,
        passwordChangedAt: new Date(),
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    const revokedCount = await revokeAllSessions(target.id, transaction);

    await appendAuditLog(
      {
        actorUserId: currentActor.id,
        action: AuditAction.USER_PASSWORD_RESET,
        targetType: "User",
        targetId: target.id,
        ipAddress: actor.ipAddress,
      },
      transaction,
    );
    await appendSessionRevocationAudit(transaction, {
      actorUserId: currentActor.id,
      targetUserId: target.id,
      revokedCount,
      ipAddress: actor.ipAddress,
    });

    return {
      revokedCount,
    };
  });
}
