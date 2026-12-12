export type KnowledgeErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VEHICLE_NOT_FOUND"
  | "VEHICLE_ARCHIVED"
  | "NOT_FOUND"
  | "EMPTY_FILE"
  | "TOO_LARGE"
  | "UNSUPPORTED_TYPE"
  | "STORAGE_UNAVAILABLE"
  | "FILE_MISSING"
  | "ATTACHMENT_NOT_USABLE"
  | "IN_USE"
  | "ALREADY_ARCHIVED"
  | "NOT_PARSEABLE"
  | "ALREADY_PARSED"
  | "PARSER_BUSY"
  | "DRAFT_REVIEWED"
  | "INVALID_SOURCES"
  | "NO_CHANGES"
  | "QUERY_TOO_SHORT"
  | "AI_FAILED";

export class KnowledgeError extends Error {
  constructor(
    readonly code: KnowledgeErrorCode,
    readonly detail: string | null = null,
  ) {
    super(code);
    this.name = "KnowledgeError";
  }
}
