import { DashboardNotice } from "@/components/dashboard/dashboard-notice";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { MaintenanceTodo } from "@/components/reminders/maintenance-todo";
import { normalizeDashboardRange } from "@/lib/dashboard-range";
import { getDashboardOverview } from "@/server/dashboard/dashboard-overview";
import { getMaintenanceTodo } from "@/server/reminders/reminder-queries";

import { requireDashboardUser } from "./_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    notice?: string | string[];
    range?: string | string[];
  }>;
}) {
  const { user } = await requireDashboardUser();
  const requestedSearchParams = await searchParams;
  const requestedNotice = requestedSearchParams.notice;
  const notice =
    requestedNotice === "users-forbidden" ? "users-forbidden" : undefined;
  const range = normalizeDashboardRange(requestedSearchParams.range);
  const overview = await getDashboardOverview(
    { id: user.id, role: user.role },
    range,
  );

  // A maintenance problem never breaks the overview.
  const todo = await getMaintenanceTodo(user).catch(() => null);

  return (
    <>
      <DashboardNotice notice={notice} />
      <DashboardOverview
        maintenanceTodo={todo ? <MaintenanceTodo todo={todo} /> : null}
        overview={overview}
        role={user.role}
      />
    </>
  );
}
