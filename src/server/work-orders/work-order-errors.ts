export type WorkOrderErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "DRAFT_CLOSED"
  | "REVISION_CONFLICT"
  | "PAYLOAD_TOO_LARGE"
  | "INVALID"
  | "ATTACHMENT_NOT_USABLE"
  | "LINE_REPLACED"
  | "NO_CHANGES";

export class WorkOrderError extends Error {
  constructor(
    readonly code: WorkOrderErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "WorkOrderError";
  }
}
