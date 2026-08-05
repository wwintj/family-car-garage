import { notFound } from "next/navigation";

import { ServiceItemDetail } from "@/components/service-items/service-item-detail";
import { requireDashboardUser } from "@/app/dashboard/_lib/dashboard-auth";
import { getServiceItemForUser } from "@/server/service-items/service-item-queries";

export const dynamic = "force-dynamic";

export default async function ServiceItemDetailPage({
  params,
}: {
  params: Promise<{
    vehicleId: string;
    recordId: string;
    itemId: string;
  }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId, recordId, itemId } = await params;

  if (
    !vehicleId ||
    vehicleId.length > 30 ||
    !recordId ||
    recordId.length > 30 ||
    !itemId ||
    itemId.length > 30
  ) {
    notFound();
  }

  const item = await getServiceItemForUser(
    { id: user.id, role: user.role },
    vehicleId,
    recordId,
    itemId,
  );

  if (!item) {
    notFound();
  }

  return (
    <ServiceItemDetail canCorrect={user.role === "SUPER_ADMIN"} item={item} />
  );
}
