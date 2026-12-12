import { MaintenanceCalendar } from "@/components/reminders/maintenance-calendar";
import { TermAlerts } from "@/components/warranty/term-alerts";
import {
  getCalendar,
  normalizeCalendarMonth,
} from "@/server/reminders/reminder-queries";
import { getTermAlertsForUser } from "@/server/warranty/warranty-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function CalendarRoute({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  const { user } = await requireDashboardUser();
  const month = normalizeCalendarMonth((await searchParams).month);
  const data = await getCalendar(user, month);
  const alerts = await getTermAlertsForUser({
    id: user.id,
    role: user.role,
  }).catch(() => []);

  return (
    <>
      <MaintenanceCalendar data={data} />
      <div className="mx-auto w-full max-w-5xl">
        <TermAlerts alerts={alerts} />
      </div>
    </>
  );
}
