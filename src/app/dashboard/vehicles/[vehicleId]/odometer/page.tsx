import { notFound } from "next/navigation";

import { VehicleObservationPage } from "@/components/vehicle-observations/vehicle-observation-page";
import {
  QUICK_ADD_PARAM,
  resolveObservationPrefill,
  resolveObservationQuickAdd,
} from "@/lib/quick-add";
import { getVehicleObservationPageForUser } from "@/server/vehicle-observations/vehicle-observation-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleOdometerPage({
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

  const data = await getVehicleObservationPageForUser(
    {
      id: user.id,
      role: user.role,
    },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  const query = await searchParams;
  const initialCreate = resolveObservationQuickAdd(
    query[QUICK_ADD_PARAM],
    data.vehicle,
  );
  const prefill = initialCreate
    ? resolveObservationPrefill(query, data.vehicle)
    : {};

  return (
    <VehicleObservationPage
      canCorrect={user.role === "SUPER_ADMIN"}
      data={data}
      initialCreate={initialCreate}
      prefill={prefill}
    />
  );
}
