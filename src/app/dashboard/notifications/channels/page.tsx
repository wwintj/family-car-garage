import { NotifyChannelsPage } from "@/components/notify/notify-channels-page";
import { getNotifyChannelsPage } from "@/server/notify/notify-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function NotifyChannelsRoute() {
  const { user } = await requireDashboardUser();
  const data = await getNotifyChannelsPage(user);

  return <NotifyChannelsPage data={data} />;
}
