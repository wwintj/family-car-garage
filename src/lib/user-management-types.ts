import type { UserRole } from "@/lib/role-labels";
import type { UserStatus } from "@/lib/user-status-labels";

export type ManagedUserDto = {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  mustChangePassword: boolean;
  failedLoginCount: number;
  isLocked: boolean;
  createdAt: string;
  lastLoginAt: string;
};
