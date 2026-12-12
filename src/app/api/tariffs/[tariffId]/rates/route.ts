import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import {
  rateSchema,
  recordIdSchema,
} from "@/server/finance/finance-validation";
import { addTariffRate } from "@/server/tariffs/tariff-management";

type RouteContext = { params: Promise<{ tariffId: string }> };

export const POST = withFinanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "电价暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const tariffId = recordIdSchema.safeParse((await context.params).tariffId);
    if (!tariffId.success) {
      return financeJson({ message: "记录不存在" }, 404);
    }
    const parsed = rateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await addTariffRate(actor, tariffId.data, parsed.data);
    return financeJson({ message: "新电价已生效", ...result }, 201);
  },
);
