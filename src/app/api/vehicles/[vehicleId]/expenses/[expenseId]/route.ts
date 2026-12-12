import { changeVehicleExpense } from "@/server/expenses/expense-management";
import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import {
  correctExpenseSchema,
  recordIdSchema,
} from "@/server/finance/finance-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; expenseId: string }>;
};

export const PATCH = withFinanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "更正暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    const expenseId = recordIdSchema.safeParse(params.expenseId);
    if (!vehicleId.success || !expenseId.success) {
      return financeJson({ message: "记录不存在" }, 404);
    }
    const parsed = correctExpenseSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await changeVehicleExpense(
      actor,
      vehicleId.data,
      expenseId.data,
      parsed.data,
    );
    return financeJson({ message: "费用已更正", ...result }, 200);
  },
);
