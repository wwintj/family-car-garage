export type WarrantyErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "NO_CHANGES"
  | "ATTACHMENT_NOT_USABLE"
  | "RECORD_NOT_USABLE"
  | "PACKAGE_NOT_USABLE"
  | "PACKAGE_EXHAUSTED"
  | "POLICY_NOT_USABLE"
  | "ALREADY_VOIDED"
  | "INVALID";

export class WarrantyError extends Error {
  constructor(
    readonly code: WarrantyErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "WarrantyError";
  }
}
