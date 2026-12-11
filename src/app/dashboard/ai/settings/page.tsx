import { notFound } from "next/navigation";

import { AiSettingsPage } from "@/components/ai/ai-settings-page";
import { getAiSettingsPage } from "@/server/ai/ai-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function AiSettingsRoute() {
  const { user } = await requireDashboardUser();

  // Same response as an unknown page, so members cannot probe for it.
  if (user.role !== "SUPER_ADMIN") {
    notFound();
  }

  const data = await getAiSettingsPage();

  return <AiSettingsPage data={data} />;
}
