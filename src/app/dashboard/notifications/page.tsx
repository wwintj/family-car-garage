import { NotificationsPage } from "@/components/reminders/notifications-page";
import { getRemindersPage } from "@/server/reminders/reminder-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function NotificationsRoute() {
  const { user } = await requireDashboardUser();
  const data = await getRemindersPage(user);

  return <NotificationsPage data={data} />;
}
