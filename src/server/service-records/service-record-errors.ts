import "server-only";

export type ServiceRecordErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "RECORD_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NO_CHANGES"
  | "VERSION_CONFLICT";

export class ServiceRecordError extends Error {
  constructor(readonly code: ServiceRecordErrorCode) {
    super("Service record operation rejected");
    this.name = "ServiceRecordError";
  }
}
