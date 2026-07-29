import "server-only";

export type UserManagementErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "USER_NOT_FOUND"
  | "USERNAME_EXISTS"
  | "SELF_PROTECTED"
  | "SUPER_ADMIN_PROTECTED"
  | "NO_CHANGES";

export type NoChangesKind = "profile" | "status";

export class UserManagementError extends Error {
  constructor(
    readonly code: UserManagementErrorCode,
    readonly noChangesKind?: NoChangesKind,
  ) {
    super("User management operation rejected");
    this.name = "UserManagementError";
  }
}
