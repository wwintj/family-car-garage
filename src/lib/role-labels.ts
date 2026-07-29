export const ROLE_LABELS = {
  SUPER_ADMIN: "超级管理员",
  FAMILY_ADMIN: "家庭管理员",
  MEMBER: "家庭成员",
} as const;

export type UserRole = keyof typeof ROLE_LABELS;

export function getRoleLabel(role: string): string {
  return role in ROLE_LABELS ? ROLE_LABELS[role as UserRole] : "未知角色";
}
