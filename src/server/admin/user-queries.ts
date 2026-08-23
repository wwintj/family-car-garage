import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { BUSINESS_TIME_ZONE } from "@/lib/business-time";
import type { ManagedUserDto } from "@/lib/user-management-types";
import { getPrismaClient } from "@/server/db/prisma";

const managedUserSelect = {
  id: true,
  username: true,
  displayName: true,
  role: true,
  status: true,
  mustChangePassword: true,
  failedLoginCount: true,
  lockedUntil: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const shanghaiDateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatShanghaiDateTime(value: Date): string {
  const parts = Object.fromEntries(
    shanghaiDateTimeFormatter
      .formatToParts(value)
      .map((part) => [part.type, part.value]),
  );

  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export async function listManagedUsers(): Promise<ManagedUserDto[]> {
  const users = await getPrismaClient().user.findMany({
    select: managedUserSelect,
    orderBy: {
      createdAt: "asc",
    },
  });
  const now = new Date();

  return users.map((user) => ({
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    failedLoginCount: user.failedLoginCount,
    isLocked: user.lockedUntil !== null && user.lockedUntil > now,
    createdAt: formatShanghaiDateTime(user.createdAt),
    lastLoginAt: user.lastLoginAt
      ? formatShanghaiDateTime(user.lastLoginAt)
      : "尚未登录",
  }));
}
