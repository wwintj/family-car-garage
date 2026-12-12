import { createVehicleExpense } from "@/server/expenses/expense-management";
import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import {
  createExpenseSchema,
  recordIdSchema,
} from "@/server/finance/finance-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withFinanceRoute<RouteContext>(
  { adminOnly: false, failureMessage: "费用暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    if (!vehicleId.success) {
      return financeJson({ message: "车辆不存在" }, 404);
    }
    const parsed = createExpenseSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await createVehicleExpense(
      actor,
      vehicleId.data,
      parsed.data.fields,
    );
    return financeJson({ message: "费用已记录", ...result }, 201);
  },
);
