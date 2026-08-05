import "server-only";

export type ServiceItemErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "RESOURCE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NO_CHANGES"
  | "VERSION_CONFLICT";

export class ServiceItemError extends Error {
  constructor(readonly code: ServiceItemErrorCode) {
    super("Service item operation rejected");
    this.name = "ServiceItemError";
  }
}
