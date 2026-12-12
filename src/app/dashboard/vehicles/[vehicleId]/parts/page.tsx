import { notFound } from "next/navigation";

import { PartsHistoryPage } from "@/components/reminders/parts-history-page";
import { getVehiclePartActivity } from "@/server/inventory/inventory-queries";
import { getPartsHistory } from "@/server/parts/parts-history-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehiclePartsRoute({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getPartsHistory(user, vehicleId);

  if (!data) {
    notFound();
  }

  const activity = await getVehiclePartActivity(user, vehicleId);

  return <PartsHistoryPage activity={activity} data={data} />;
}
