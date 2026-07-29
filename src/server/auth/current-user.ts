import "server-only";

import { getCurrentSession } from "@/server/auth/session";

export class AuthenticationError extends Error {
  readonly code = "UNAUTHENTICATED";

  constructor() {
    super("Authentication required");
    this.name = "AuthenticationError";
  }
}

export class PasswordChangeRequiredError extends Error {
  readonly code = "PASSWORD_CHANGE_REQUIRED";

  constructor() {
    super("Password change required");
    this.name = "PasswordChangeRequiredError";
  }
}

export async function getCurrentUser() {
  const session = await getCurrentSession();
  return session?.user ?? null;
}

export async function requireAuthenticatedUser() {
  const session = await getCurrentSession();

  if (!session) {
    throw new AuthenticationError();
  }

  return {
    session,
    user: session.user,
  };
}

export async function requireUser() {
  const authenticated = await requireAuthenticatedUser();

  if (authenticated.user.mustChangePassword) {
    throw new PasswordChangeRequiredError();
  }

  return authenticated;
}
