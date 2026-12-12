export type MaintenanceErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "RULE_INACTIVE"
  | "RULE_KIND_MISMATCH"
  | "DRAFT_NOT_USABLE"
  | "DRAFT_ALREADY_USED"
  | "SERVICE_RECORD_NOT_USABLE"
  | "NO_CHANGES"
  | "IMPORT_INVALID"
  | "IMPORT_EMPTY";

export class MaintenanceError extends Error {
  constructor(
    readonly code: MaintenanceErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "MaintenanceError";
  }
}
