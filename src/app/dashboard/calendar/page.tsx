import { MaintenanceCalendar } from "@/components/reminders/maintenance-calendar";
import {
  getCalendar,
  normalizeCalendarMonth,
} from "@/server/reminders/reminder-queries";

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

  return <MaintenanceCalendar data={data} />;
}
