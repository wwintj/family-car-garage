import "server-only";

export type VehicleManagementErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_IDENTIFIER_EXISTS"
  | "INVALID_ACCESS"
  | "NO_CHANGES";

export type VehicleNoChangesKind = "profile" | "status" | "access";

export class VehicleManagementError extends Error {
  constructor(
    readonly code: VehicleManagementErrorCode,
    readonly noChangesKind?: VehicleNoChangesKind,
  ) {
    super("Vehicle management operation rejected");
    this.name = "VehicleManagementError";
  }
}
