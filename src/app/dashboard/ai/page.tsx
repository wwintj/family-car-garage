import { CopilotPage } from "@/components/ai/copilot-page";
import { getAiAssistantState } from "@/server/ai/ai-queries";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function AiAssistantPage() {
  const { user } = await requireDashboardUser();
  const [state, vehicles] = await Promise.all([
    getAiAssistantState(user),
    getPrismaClient().vehicle.findMany({
      where: knowledgeVehicleWhere(user),
      select: { id: true, name: true },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      take: 20,
    }),
  ]);

  return <CopilotPage state={state} vehicles={vehicles} />;
}
