export type AiErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "AI_DISABLED"
  | "MASTER_KEY_MISSING"
  | "MEMBERS_NOT_ALLOWED"
  | "NO_ROUTE"
  | "API_KEY_MISSING"
  | "API_KEY_UNREADABLE"
  | "CONCURRENCY_LIMIT"
  | "USER_QUOTA_EXCEEDED"
  | "BUDGET_PRICE_UNKNOWN"
  | "BUDGET_EXCEEDED"
  | "PROVIDER_FAILED"
  | "PROVIDER_NOT_FOUND"
  | "MODEL_NOT_FOUND"
  | "NAME_TAKEN"
  | "MODEL_TAKEN"
  | "IN_USE"
  | "INVALID_ROUTE"
  | "UNSAFE_URL"
  | "NO_CHANGES"
  | "VEHICLE_NOT_FOUND"
  | "DRAFT_NOT_FOUND"
  | "DRAFT_CLOSED"
  | "DRAFT_IN_PROGRESS"
  | "INVALID_OUTPUT"
  | "IMAGE_NOT_USABLE"
  | "CONSENT_REQUIRED"
  | "CONFIRM_INVALID";

export class AiError extends Error {
  readonly code: AiErrorCode;
  /** Short, safe detail shown to the user (never a secret or raw body). */
  readonly detail: string | null;

  constructor(code: AiErrorCode, detail: string | null = null) {
    super(code);
    this.name = "AiError";
    this.code = code;
    this.detail = detail;
  }
}
