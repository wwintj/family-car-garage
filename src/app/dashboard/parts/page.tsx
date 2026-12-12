import { PartsCatalogPage } from "@/components/inventory/parts-catalog-page";
import { listParts } from "@/server/inventory/inventory-queries";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function PartsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireDashboardUser();
  const params = await searchParams;
  const query = first(params.q).slice(0, 80);
  const lowOnly = first(params.low) === "1";
  const includeArchived = first(params.archived) === "1";
  const parts = await listParts({ query, includeArchived, lowOnly });

  return (
    <PartsCatalogPage
      includeArchived={includeArchived}
      lowOnly={lowOnly}
      parts={parts}
      query={query}
    />
  );
}
