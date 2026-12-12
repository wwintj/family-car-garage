import { notFound } from "next/navigation";

import { VehicleMaintenancePage } from "@/components/maintenance/vehicle-maintenance-page";
import { getMaintenancePage } from "@/server/maintenance/maintenance-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleMaintenanceRoute({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getMaintenancePage(user, vehicleId);

  if (!data) {
    notFound();
  }

  return <VehicleMaintenancePage data={data} />;
}
