export const SYSTEM_STATE_ID = "global";

export type BootstrapState = {
  superAdminBootstrappedAt: Date | null;
  superAdminUserId: string | null;
};

export function isSuperAdminBootstrapBlocked(
  state: BootstrapState,
  superAdminExists: boolean,
): boolean {
  return (
    state.superAdminBootstrappedAt !== null ||
    state.superAdminUserId !== null ||
    superAdminExists
  );
}
