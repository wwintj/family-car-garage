import { KnowledgeSearchPage } from "@/components/knowledge/knowledge-search-page";
import type { KnowledgeSearchHitDto } from "@/lib/knowledge-types";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import { searchKnowledge } from "@/server/knowledge/knowledge-search";
import { listVehiclesForUser } from "@/server/vehicles/vehicle-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

function single(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string | string[];
    vehicleId?: string | string[];
  }>;
}) {
  const { user } = await requireDashboardUser();
  const params = await searchParams;
  const query = single(params.q).slice(0, 100);
  const vehicles = await listVehiclesForUser({ id: user.id, role: user.role });
  const vehicleId = vehicles.some(
    (vehicle) => vehicle.id === single(params.vehicleId),
  )
    ? single(params.vehicleId)
    : "";
  let hits: KnowledgeSearchHitDto[] | null = null;
  let error: string | null = null;

  if (query.trim()) {
    try {
      hits = await searchKnowledge(user, query, vehicleId ? { vehicleId } : {});
    } catch (caught) {
      if (
        caught instanceof KnowledgeError &&
        caught.code === "QUERY_TOO_SHORT"
      ) {
        error = "请输入至少 2 个字的关键词";
      } else {
        throw caught;
      }
    }
  }

  return (
    <KnowledgeSearchPage
      error={error}
      hits={hits}
      query={query}
      vehicleId={vehicleId}
      vehicles={vehicles.map((vehicle) => ({
        id: vehicle.id,
        name: vehicle.name,
      }))}
    />
  );
}
