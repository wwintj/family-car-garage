import "server-only";

export type EnergyRecordErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "RECORD_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "INCOMPATIBLE_TYPE"
  | "TYPE_MISMATCH"
  | "NO_CHANGES"
  | "VERSION_CONFLICT"
  | "ESTIMATE_INVALID";

export class EnergyRecordError extends Error {
  constructor(
    readonly code: EnergyRecordErrorCode,
    readonly detail: string | null = null,
  ) {
    super("Energy record operation rejected");
    this.name = "EnergyRecordError";
  }
}
