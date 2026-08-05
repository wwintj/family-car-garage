import { redirect } from "next/navigation";

import { DEFAULT_AUTHENTICATED_PATH } from "@/lib/auth-navigation";

import { requireDashboardUser } from "./_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  await requireDashboardUser();
  const requestedNotice = (await searchParams).notice;
  const noticeQuery =
    requestedNotice === "users-forbidden" ? "?notice=users-forbidden" : "";

  redirect(`${DEFAULT_AUTHENTICATED_PATH}${noticeQuery}`);
}
