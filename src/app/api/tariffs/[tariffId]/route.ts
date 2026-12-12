import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import {
  recordIdSchema,
  updateTariffSchema,
} from "@/server/finance/finance-validation";
import { updateTariff } from "@/server/tariffs/tariff-management";

type RouteContext = { params: Promise<{ tariffId: string }> };

export const PATCH = withFinanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "电价方案暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const tariffId = recordIdSchema.safeParse((await context.params).tariffId);
    if (!tariffId.success) {
      return financeJson({ message: "记录不存在" }, 404);
    }
    const parsed = updateTariffSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await updateTariff(actor, tariffId.data, parsed.data);
    return financeJson({ message: "电价方案已更新", ...result }, 200);
  },
);
