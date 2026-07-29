import {
  LOGIN_FAILURE_LIMIT,
  LOGIN_LOCK_MINUTES,
} from "@/server/auth/constants";

export type LoginStateSnapshot = {
  failedLoginCount: number;
  lockedUntil: Date | null;
};

export type LoginFailureTransition = {
  failedLoginCount: number;
  lockedUntil: Date | null;
  locked: boolean;
};

export function transitionLoginFailure(
  snapshot: LoginStateSnapshot,
  now: Date,
): LoginFailureTransition {
  const previousLockExpired =
    snapshot.lockedUntil !== null && snapshot.lockedUntil <= now;
  const failedLoginCount = previousLockExpired
    ? 1
    : Math.min(snapshot.failedLoginCount + 1, LOGIN_FAILURE_LIMIT);
  const locked = failedLoginCount >= LOGIN_FAILURE_LIMIT;

  return {
    failedLoginCount,
    lockedUntil: locked
      ? new Date(now.getTime() + LOGIN_LOCK_MINUTES * 60 * 1_000)
      : null,
    locked,
  };
}

export function resetLoginState(): LoginStateSnapshot {
  return {
    failedLoginCount: 0,
    lockedUntil: null,
  };
}
