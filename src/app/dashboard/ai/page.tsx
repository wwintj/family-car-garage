import { AiAssistant } from "@/components/ai/ai-assistant";
import { getAiAssistantState } from "@/server/ai/ai-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function AiAssistantPage() {
  const { user } = await requireDashboardUser();
  const state = await getAiAssistantState(user);

  return <AiAssistant state={state} />;
}
