export const USER_STATUS_LABELS = {
  ACTIVE: "正常",
  DISABLED: "已禁用",
} as const;

export type UserStatus = keyof typeof USER_STATUS_LABELS;

export function getUserStatusLabel(status: string): string {
  return status in USER_STATUS_LABELS
    ? USER_STATUS_LABELS[status as UserStatus]
    : "未知状态";
}
