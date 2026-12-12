import { notFound } from "next/navigation";

import { ModificationListPage } from "@/components/modifications/modification-list-page";
import { getModificationListForUser } from "@/server/modifications/modification-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleModificationsRoute({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getModificationListForUser(
    { id: user.id, role: user.role },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <ModificationListPage data={data} />;
}
