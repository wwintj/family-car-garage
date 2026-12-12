import { PurchasesPage } from "@/components/inventory/purchases-page";
import {
  getVehicleOptions,
  getVoucherOptions,
  listPartOptions,
  listPurchases,
} from "@/server/inventory/inventory-queries";

import { requireDashboardUser } from "../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function PurchasesRoute({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  const { user } = await requireDashboardUser();
  const startNew = (await searchParams).new === "1";
  const [purchases, parts, vehicles, vouchers] = await Promise.all([
    listPurchases(user),
    listPartOptions(),
    getVehicleOptions(user),
    getVoucherOptions(user),
  ]);

  return (
    <PurchasesPage
      parts={parts}
      purchases={purchases}
      startNew={startNew}
      vehicles={vehicles}
      vouchers={vouchers}
    />
  );
}
