import "server-only";

export type FinanceErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "NO_CHANGES"
  | "ALREADY_VOIDED"
  | "ATTACHMENT_NOT_USABLE"
  | "INVALID";

export class FinanceError extends Error {
  constructor(
    readonly code: FinanceErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "FinanceError";
  }
}
