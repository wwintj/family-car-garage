export type ModificationErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "NO_CHANGES"
  | "TARGET_NOT_USABLE"
  | "ALREADY_LINKED"
  | "ALREADY_VOIDED"
  | "SPEC_REJECTED";

export class ModificationError extends Error {
  constructor(
    readonly code: ModificationErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "ModificationError";
  }
}
