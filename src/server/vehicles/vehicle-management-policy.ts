export type VehicleActor = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

export function canViewAllVehicles(role: VehicleActor["role"]): boolean {
  return role === "SUPER_ADMIN";
}

export function canManageVehicles(actor: VehicleActor): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword
  );
}

export function calculateVehicleAccessChanges(
  currentUserIds: readonly string[],
  desiredUserIds: readonly string[],
) {
  const current = new Set(currentUserIds);
  const desired = new Set(desiredUserIds);

  return {
    grantedUserIds: [...desired]
      .filter((userId) => !current.has(userId))
      .sort(),
    revokedUserIds: [...current]
      .filter((userId) => !desired.has(userId))
      .sort(),
  };
}
