import { notFound } from "next/navigation";

import { EnergyRecordPage } from "@/components/energy-records/energy-record-page";
import { QUICK_ADD_PARAM, resolveEnergyQuickAdd } from "@/lib/quick-add";
import { getVehicleEnergyPageForUser } from "@/server/energy-records/energy-record-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleEnergyPage({
  params,
  searchParams,
}: {
  params: Promise<{
    vehicleId: string;
  }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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

  const initialCreateType = resolveEnergyQuickAdd(
    (await searchParams)[QUICK_ADD_PARAM],
    data.vehicle,
  );

  return <EnergyRecordPage data={data} initialCreateType={initialCreateType} />;
}
