import { notFound } from "next/navigation";

import { DocumentDetailPage } from "@/components/knowledge/document-detail-page";
import { getDocumentPage } from "@/server/knowledge/knowledge-queries";

import { requireDashboardUser } from "../../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleDocumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ vehicleId: string; documentId: string }>;
  searchParams: Promise<{ chunk?: string | string[] }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId, documentId } = await params;
  const { chunk } = await searchParams;

  if (
    !vehicleId ||
    vehicleId.length > 30 ||
    !documentId ||
    documentId.length > 30
  ) {
    notFound();
  }

  const data = await getDocumentPage(user, vehicleId, documentId);

  if (!data) {
    notFound();
  }

  return (
    <DocumentDetailPage
      data={data}
      highlightChunkId={
        typeof chunk === "string" && chunk.length <= 30 ? chunk : null
      }
    />
  );
}
