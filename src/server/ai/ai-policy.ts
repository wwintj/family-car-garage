import type { UserRole, UserStatus } from "@/generated/prisma/client";

type AiActorState = {
  role: UserRole;
  status: UserStatus;
  mustChangePassword: boolean;
};

function isActive(user: AiActorState): boolean {
  return user.status === "ACTIVE" && !user.mustChangePassword;
}

/** AI configuration (providers, keys, routes, limits) is super-admin only. */
export function canConfigureAi(user: AiActorState): boolean {
  return isActive(user) && user.role === "SUPER_ADMIN";
}

/** Using AI requires an active account; members need explicit permission. */
export function canUseAi(
  user: AiActorState,
  setting: { allowMembers: boolean },
): boolean {
  return (
    isActive(user) && (user.role === "SUPER_ADMIN" || setting.allowMembers)
  );
}
