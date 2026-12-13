import { notFound } from "next/navigation";

import { ServiceRecordDetail } from "@/components/service-records/service-record-detail";
import { mapProviderFromEnv } from "@/lib/map-links";
import { getServiceItemSectionForUser } from "@/server/service-items/service-item-queries";
import { getServiceRecordForUser } from "@/server/service-records/service-record-queries";
import { ServiceCoverageSection } from "@/components/warranty/service-coverage-section";
import { WorkOrderSection } from "@/components/work-orders/work-order-section";
import { getServiceRecordCoverageForUser } from "@/server/warranty/warranty-queries";
import { getWorkOrderSectionForUser } from "@/server/work-orders/work-order-queries";

import { requireDashboardUser } from "../../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function ServiceRecordDetailPage({
  params,
}: {
  params: Promise<{ vehicleId: string; recordId: string }>;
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

  const record = await getServiceRecordForUser(
    { id: user.id, role: user.role },
    vehicleId,
    recordId,
  );

  if (!record) {
    notFound();
  }

  const itemSection = await getServiceItemSectionForUser(
    { id: user.id, role: user.role },
    vehicleId,
    recordId,
  );

  if (!itemSection) {
    notFound();
  }

  const workOrder = await getWorkOrderSectionForUser(
    { id: user.id, role: user.role },
    vehicleId,
    recordId,
  );

  const coverage = await getServiceRecordCoverageForUser(
    { id: user.id, role: user.role },
    recordId,
  );

  return (
    <>
      <ServiceRecordDetail
        canCorrect={user.role === "SUPER_ADMIN"}
        itemSection={itemSection}
        mapProvider={mapProviderFromEnv(process.env)}
        record={record}
      />
      {workOrder ? (
        <div className="mx-auto w-full max-w-5xl">
          <WorkOrderSection
            canCorrect={user.role === "SUPER_ADMIN"}
            recordId={recordId}
            section={workOrder}
            vehicleId={vehicleId}
          />
        </div>
      ) : null}
      {coverage ? (
        <div className="mx-auto w-full max-w-5xl">
          <ServiceCoverageSection
            canAdd={record.vehicle.status === "ACTIVE"}
            recordId={recordId}
            section={coverage}
          />
        </div>
      ) : null}
    </>
  );
}
