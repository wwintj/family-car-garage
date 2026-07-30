import { VehicleManagement } from "@/components/vehicles/vehicle-management";
import { listVehiclesForUser } from "@/server/vehicles/vehicle-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehiclesPage() {
  const { user } = await requireDashboardUser();
  const vehicles = await listVehiclesForUser({
    id: user.id,
    role: user.role,
  });

  return <VehicleManagement initialVehicles={vehicles} role={user.role} />;
}
