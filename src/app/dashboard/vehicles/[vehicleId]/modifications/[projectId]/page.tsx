import { notFound } from "next/navigation";

import { ModificationDetailPage } from "@/components/modifications/modification-detail-page";
import { getModificationDetailForUser } from "@/server/modifications/modification-queries";

import { requireDashboardUser } from "../../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleModificationRoute({
  params,
}: {
  params: Promise<{ vehicleId: string; projectId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId, projectId } = await params;

  if (
    !vehicleId ||
    vehicleId.length > 30 ||
    !projectId ||
    projectId.length > 30
  ) {
    notFound();
  }

  const data = await getModificationDetailForUser(
    { id: user.id, role: user.role },
    vehicleId,
    projectId,
  );

  if (!data) {
    notFound();
  }

  return <ModificationDetailPage data={data} />;
}
