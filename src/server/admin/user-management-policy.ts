export type ManagementActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export type ManagementTarget = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

export function canPerformUserManagement(actor: ManagementActor): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword
  );
}

export function canCreateManagedRole(role: ManagementTarget["role"]): boolean {
  return role === "FAMILY_ADMIN" || role === "MEMBER";
}

export function canUpdateUserProfile(
  actor: ManagementActor,
  target: ManagementTarget,
  submitsRole: boolean,
): boolean {
  if (!canPerformUserManagement(actor)) {
    return false;
  }

  if (target.id === actor.id) {
    return !submitsRole;
  }

  return target.role !== "SUPER_ADMIN";
}

export function canChangeUserStatus(
  actor: ManagementActor,
  target: ManagementTarget,
): boolean {
  return (
    canPerformUserManagement(actor) &&
    target.id !== actor.id &&
    target.role !== "SUPER_ADMIN"
  );
}

export function canResetUserPassword(
  actor: ManagementActor,
  target: ManagementTarget,
): boolean {
  return canChangeUserStatus(actor, target);
}
