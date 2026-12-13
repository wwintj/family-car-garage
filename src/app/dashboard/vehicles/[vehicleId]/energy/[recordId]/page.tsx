import { notFound } from "next/navigation";

import { EnergyRecordDetail } from "@/components/energy-records/energy-record-detail";
import { mapProviderFromEnv } from "@/lib/map-links";
import { getEnergyRecordForUser } from "@/server/energy-records/energy-record-queries";

import { requireDashboardUser } from "../../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function EnergyRecordDetailPage({
  params,
}: {
  params: Promise<{
    vehicleId: string;
    recordId: string;
  }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId, recordId } = await params;

  if (
    !vehicleId ||
    vehicleId.length > 30 ||
    !recordId ||
    recordId.length > 30
  ) {
    notFound();
  }

  const record = await getEnergyRecordForUser(
    {
      id: user.id,
      role: user.role,
    },
    vehicleId,
    recordId,
  );

  if (!record) {
    notFound();
  }

  return (
    <EnergyRecordDetail
      canCorrect={user.role === "SUPER_ADMIN"}
      mapProvider={mapProviderFromEnv(process.env)}
      record={record}
    />
  );
}
