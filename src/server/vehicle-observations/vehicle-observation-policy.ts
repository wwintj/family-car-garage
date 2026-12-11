export type VehicleObservationActor = {
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

/** Same rule as creating an energy record. */
export function canCreateVehicleObservation(
  actor: VehicleObservationActor,
  vehicle: { status: "ACTIVE" | "ARCHIVED" },
  hasVehicleAccess: boolean,
): boolean {
  return (
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword &&
    vehicle.status === "ACTIVE" &&
    (actor.role === "SUPER_ADMIN" || hasVehicleAccess)
  );
}

/** Corrections and voids append a version and are super-admin only. */
export function canCorrectVehicleObservation(
  actor: VehicleObservationActor,
): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword
  );
}
