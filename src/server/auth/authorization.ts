import "server-only";

import type { UserRole } from "@/generated/prisma/client";

import { requireUser } from "@/server/auth/current-user";
import { isRoleAllowed } from "@/server/auth/role";

export class AuthorizationError extends Error {
  readonly code = "FORBIDDEN";

  constructor() {
    super("Insufficient permissions");
    this.name = "AuthorizationError";
  }
}

export async function requireRole(...allowedRoles: UserRole[]) {
  const authenticated = await requireUser();

  if (!isRoleAllowed(authenticated.user.role, allowedRoles)) {
    throw new AuthorizationError();
  }

  return authenticated;
}
