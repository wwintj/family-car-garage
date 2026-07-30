import { notFound } from "next/navigation";

import { EnergyRecordPage } from "@/components/energy-records/energy-record-page";
import { getVehicleEnergyPageForUser } from "@/server/energy-records/energy-record-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleEnergyPage({
  params,
}: {
  params: Promise<{
    vehicleId: string;
  }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getVehicleEnergyPageForUser(
    {
      id: user.id,
      role: user.role,
    },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <EnergyRecordPage data={data} />;
}
