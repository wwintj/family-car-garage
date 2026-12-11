import "server-only";

import type { OdometerRollbackDetailDto } from "@/lib/vehicle-observation-types";

export type VehicleObservationErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "OBSERVATION_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "INCOMPATIBLE_FIELD"
  | "ODOMETER_ROLLBACK"
  | "NO_CHANGES"
  | "VERSION_CONFLICT";

export class VehicleObservationError extends Error {
  constructor(
    readonly code: VehicleObservationErrorCode,
    readonly rollback?: OdometerRollbackDetailDto,
  ) {
    super("Vehicle observation operation rejected");
    this.name = "VehicleObservationError";
  }
}
