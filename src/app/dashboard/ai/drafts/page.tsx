import { AiDraftsPage } from "@/components/ai/ai-drafts-page";
import { getAiDraftsPage } from "@/server/copilot/ai-draft-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function AiDraftsRoute() {
  const { user } = await requireDashboardUser();
  const data = await getAiDraftsPage(user);

  return <AiDraftsPage data={data} />;
}
