export type InventoryErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "PART_ARCHIVED"
  | "INSUFFICIENT_STOCK"
  | "BATCH_NOT_USABLE"
  | "ALREADY_OPENED"
  | "RETURN_EXCEEDS_ISSUE"
  | "SOURCE_NOT_USABLE"
  | "NOT_REVERSIBLE"
  | "ALREADY_REVERSED"
  | "HAS_DEPENDENTS"
  | "PURCHASE_IN_USE"
  | "ALREADY_VOIDED"
  | "ATTACHMENT_NOT_USABLE"
  | "IDEMPOTENCY_CONFLICT"
  | "NO_CHANGES"
  | "ALREADY_CLOSED";

export class InventoryError extends Error {
  constructor(
    readonly code: InventoryErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "InventoryError";
  }
}
