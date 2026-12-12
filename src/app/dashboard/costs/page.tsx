import { CostCenter } from "@/components/costs/cost-center";
import { getCostPageForUser } from "@/server/costs/cost-queries";
import { costQuerySchema } from "@/server/finance/finance-validation";

import { requireDashboardUser } from "../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function CostsRoute({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user } = await requireDashboardUser();
  const raw = await searchParams;
  const one = (key: string) => {
    const value = raw[key];
    return typeof value === "string" && value !== "" ? value : null;
  };
  const query = costQuerySchema.parse({
    basis: one("basis") ?? undefined,
    year: one("year"),
    month: one("month"),
    vehicleId: one("vehicleId"),
  });
  const data = await getCostPageForUser(
    { id: user.id, role: user.role },
    query,
  );

  return <CostCenter data={data} />;
}
