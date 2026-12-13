import {
  LOGIN_FAILURE_LIMIT,
  LOGIN_IP_FAILURE_LIMIT,
  LOGIN_IP_WINDOW_MINUTES,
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

/** M13: start of the window in which an IP's failed logins are counted. */
export function ipFailureWindowStart(now: Date): Date {
  return new Date(now.getTime() - LOGIN_IP_WINDOW_MINUTES * 60 * 1_000);
}

/** M13: an IP is refused once it reached the failure limit in the window. */
export function ipIsThrottled(recentFailures: number): boolean {
  return recentFailures >= LOGIN_IP_FAILURE_LIMIT;
}
