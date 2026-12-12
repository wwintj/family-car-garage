import { notFound } from "next/navigation";

import { AiDraftReview } from "@/components/ai/ai-draft-review";
import { getAiDraftDetail } from "@/server/copilot/ai-draft-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function AiDraftRoute({
  params,
}: {
  params: Promise<{ draftId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { draftId } = await params;

  if (!/^[a-z0-9]{1,30}$/.test(draftId)) {
    notFound();
  }

  const draft = await getAiDraftDetail(user, draftId);

  if (!draft) {
    notFound();
  }

  return <AiDraftReview draft={draft} key={`${draft.id}:${draft.status}`} />;
}
