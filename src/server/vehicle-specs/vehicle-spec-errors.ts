import "server-only";

export type VehicleSpecErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "SPEC_NOT_FOUND"
  | "SPEC_NOT_APPLICABLE"
  | "TOO_MANY_SPECS"
  | "NO_CHANGES"
  | "VERSION_CONFLICT";

export class VehicleSpecError extends Error {
  constructor(readonly code: VehicleSpecErrorCode) {
    super("Vehicle specification operation rejected");
    this.name = "VehicleSpecError";
  }
}
