import { notFound } from "next/navigation";

import { ExpensePage } from "@/components/costs/expense-page";
import { getExpensePageForUser } from "@/server/expenses/expense-queries";

import { requireDashboardUser } from "../../../_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function VehicleExpensesRoute({
  params,
}: {
  params: Promise<{ vehicleId: string }>;
}) {
  const { user } = await requireDashboardUser();
  const { vehicleId } = await params;

  if (!vehicleId || vehicleId.length > 30) {
    notFound();
  }

  const data = await getExpensePageForUser(
    { id: user.id, role: user.role },
    vehicleId,
  );

  if (!data) {
    notFound();
  }

  return <ExpensePage data={data} />;
}
