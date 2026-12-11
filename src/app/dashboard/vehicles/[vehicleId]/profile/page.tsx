import { notFound } from "next/navigation";

import { VehicleSpecPage } from "@/components/vehicle-specs/vehicle-spec-page";
import { getVehicleSpecPageForUser } from "@/server/vehicle-specs/vehicle-spec-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleProfilePage({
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

  const data = await getVehicleSpecPageForUser(
    {
      id: user.id,
      role: user.role,
    },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <VehicleSpecPage canEdit={user.role === "SUPER_ADMIN"} data={data} />;
}
