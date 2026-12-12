import { notFound } from "next/navigation";

import { ServiceRecordPage } from "@/components/service-records/service-record-page";
import { WorkOrderDrafts } from "@/components/work-orders/work-order-drafts";
import { QUICK_ADD_PARAM, resolveServiceQuickAdd } from "@/lib/quick-add";
import { getVehicleServicePageForUser } from "@/server/service-records/service-record-queries";
import { getWorkOrderDraftsForUser } from "@/server/work-orders/work-order-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleServicePage({
  params,
  searchParams,
}: {
  params: Promise<{ vehicleId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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

  const initialCreateType = resolveServiceQuickAdd(
    (await searchParams)[QUICK_ADD_PARAM],
    data.vehicle,
  );

  const drafts =
    (await getWorkOrderDraftsForUser(
      { id: user.id, role: user.role },
      vehicleId,
    )) ?? [];

  return (
    <ServiceRecordPage
      data={data}
      initialCreateType={initialCreateType}
      workOrders={
        <WorkOrderDrafts
          canCreate={data.vehicle.status === "ACTIVE"}
          drafts={drafts}
          vehicleId={data.vehicle.id}
        />
      }
    />
  );
}
