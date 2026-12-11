export type VehicleSpecActor = {
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

/** Technical profile edits follow the existing vehicle profile rule. */
export function canEditVehicleSpecs(actor: VehicleSpecActor): boolean {
  return (
    actor.role === "SUPER_ADMIN" &&
    actor.status === "ACTIVE" &&
    !actor.mustChangePassword
  );
}
