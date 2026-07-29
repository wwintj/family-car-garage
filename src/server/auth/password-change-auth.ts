import "server-only";

export type PasswordChangeUserState = {
  id: string;
  status: "ACTIVE" | "DISABLED";
} | null;

export type PasswordChangeSessionState = {
  userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
} | null;

export function isPasswordChangeTransactionAuthenticated(
  expectedUserId: string,
  user: PasswordChangeUserState,
  session: PasswordChangeSessionState,
  now: Date,
): boolean {
  return (
    user !== null &&
    user.id === expectedUserId &&
    user.status === "ACTIVE" &&
    session !== null &&
    session.userId === user.id &&
    session.revokedAt === null &&
    session.expiresAt > now
  );
}
