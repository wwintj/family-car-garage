import { notFound } from "next/navigation";

import { VehicleDetail } from "@/components/vehicles/vehicle-detail";
import {
  getVehicleForUser,
  listVehicleAccessUsers,
} from "@/server/vehicles/vehicle-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleDetailPage({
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

  const vehicle = await getVehicleForUser(
    {
      id: user.id,
      role: user.role,
    },
    vehicleId,
  );

  if (!vehicle) {
    notFound();
  }

  const canManage = user.role === "SUPER_ADMIN";
  const accessUsers = canManage ? await listVehicleAccessUsers(vehicle.id) : [];

  return (
    <VehicleDetail
      accessUsers={accessUsers}
      canManage={canManage}
      vehicle={vehicle}
    />
  );
}
