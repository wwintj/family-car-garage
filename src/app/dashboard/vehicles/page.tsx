import { VehicleManagement } from "@/components/vehicles/vehicle-management";
import { DashboardNotice } from "@/components/dashboard/dashboard-notice";
import { listVehiclesForUser } from "@/server/vehicles/vehicle-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehiclesPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string | string[] }>;
}) {
  const { user } = await requireDashboardUser();
  const requestedNotice = (await searchParams).notice;
  const notice =
    typeof requestedNotice === "string" ? requestedNotice : undefined;
  const vehicles = await listVehiclesForUser({
    id: user.id,
    role: user.role,
  });

  return (
    <>
      <DashboardNotice notice={notice} />
      <VehicleManagement initialVehicles={vehicles} role={user.role} />
    </>
  );
}
