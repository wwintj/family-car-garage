import { notFound } from "next/navigation";

import { WorkOrderEditor } from "@/components/work-orders/work-order-editor";
import { getWorkOrderDraftPageForUser } from "@/server/work-orders/work-order-queries";

import { requireDashboardUser } from "../../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function WorkOrderDraftPage({
  params,
}: {
  params: Promise<{ vehicleId: string; draftId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId, draftId } = await params;

  if (
    !/^[a-z0-9]{1,30}$/.test(vehicleId) ||
    !/^[a-z0-9]{1,30}$/.test(draftId)
  ) {
    notFound();
  }

  const data = await getWorkOrderDraftPageForUser(
    { id: user.id, role: user.role },
    vehicleId,
    draftId,
  );

  if (!data) {
    notFound();
  }

  return (
    <WorkOrderEditor
      data={data}
      key={`${data.draft.id}:${data.draft.revision}`}
    />
  );
}
