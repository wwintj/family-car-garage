import { notFound } from "next/navigation";

import { ServiceRecordPage } from "@/components/service-records/service-record-page";
import { getVehicleServicePageForUser } from "@/server/service-records/service-record-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleServicePage({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getVehicleServicePageForUser(
    { id: user.id, role: user.role },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <ServiceRecordPage data={data} />;
}
