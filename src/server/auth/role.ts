import "server-only";

import type { UserRole } from "@/generated/prisma/client";

export function isRoleAllowed(
  currentRole: UserRole,
  allowedRoles: readonly UserRole[],
): boolean {
  return allowedRoles.includes(currentRole);
}
