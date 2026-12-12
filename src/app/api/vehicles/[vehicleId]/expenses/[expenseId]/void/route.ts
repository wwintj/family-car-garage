import { changeVehicleExpense } from "@/server/expenses/expense-management";
import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import {
  recordIdSchema,
  voidExpenseSchema,
} from "@/server/finance/finance-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; expenseId: string }>;
};

export const POST = withFinanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "作废暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    const expenseId = recordIdSchema.safeParse(params.expenseId);
    if (!vehicleId.success || !expenseId.success) {
      return financeJson({ message: "记录不存在" }, 404);
    }
    const parsed = voidExpenseSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await changeVehicleExpense(
      actor,
      vehicleId.data,
      expenseId.data,
      { void: true, reason: parsed.data.reason },
    );
    return financeJson({ message: "费用已作废", ...result }, 200);
  },
);
