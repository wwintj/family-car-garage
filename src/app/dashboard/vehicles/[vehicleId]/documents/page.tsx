import { notFound } from "next/navigation";

import { VehicleKnowledgePage } from "@/components/knowledge/vehicle-knowledge-page";
import { getVehicleKnowledgePage } from "@/server/knowledge/knowledge-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleDocumentsPage({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getVehicleKnowledgePage(user, vehicleId);

  if (!data) {
    notFound();
  }

  return <VehicleKnowledgePage data={data} />;
}
