import { notFound } from "next/navigation";

import { WarrantyPage } from "@/components/warranty/warranty-page";
import { getWarrantyPageForUser } from "@/server/warranty/warranty-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleWarrantyRoute({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getWarrantyPageForUser(
    { id: user.id, role: user.role },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <WarrantyPage data={data} />;
}
