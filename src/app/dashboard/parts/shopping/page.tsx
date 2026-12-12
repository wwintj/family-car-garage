import { ShoppingPage } from "@/components/inventory/shopping-page";
import { getShoppingPage } from "@/server/inventory/inventory-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function ShoppingRoute() {
  await requireDashboardUser();
  const data = await getShoppingPage();

  return <ShoppingPage data={data} />;
}
