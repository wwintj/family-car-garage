import { notFound } from "next/navigation";

import { PartDetailPage } from "@/components/inventory/part-detail-page";
import { getPartDetail } from "@/server/inventory/inventory-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function PartDetailRoute({
  params,
}: {
  params: Promise<{ partId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { partId } = await params;

  if (!/^[a-z0-9]{1,30}$/.test(partId)) {
    notFound();
  }

  const data = await getPartDetail(user, partId);

  if (!data) {
    notFound();
  }

  return <PartDetailPage data={data} />;
}
