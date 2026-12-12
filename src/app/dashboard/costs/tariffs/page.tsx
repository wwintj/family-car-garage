import { TariffPage } from "@/components/costs/tariff-page";
import { getTariffPage } from "@/server/tariffs/tariff-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function TariffsRoute() {
  const { user } = await requireDashboardUser();
  const data = await getTariffPage({ role: user.role });
  return <TariffPage data={data} />;
}
