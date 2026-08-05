import { notFound } from "next/navigation";

import { ServiceRecordDetail } from "@/components/service-records/service-record-detail";
import { getServiceItemSectionForUser } from "@/server/service-items/service-item-queries";
import { getServiceRecordForUser } from "@/server/service-records/service-record-queries";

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

  return (
    <ServiceRecordDetail
      canCorrect={user.role === "SUPER_ADMIN"}
      itemSection={itemSection}
      record={record}
    />
  );
}
