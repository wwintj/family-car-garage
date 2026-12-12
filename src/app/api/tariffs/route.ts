import {
  financeJson,
  readJsonBody,
  validationFailure,
  withFinanceRoute,
} from "@/server/finance/finance-http";
import { createTariffSchema } from "@/server/finance/finance-validation";
import { createTariff } from "@/server/tariffs/tariff-management";

export const POST = withFinanceRoute<unknown>(
  { adminOnly: true, failureMessage: "电价方案暂时无法保存，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createTariffSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }
    const result = await createTariff(actor, parsed.data);
    return financeJson({ message: "电价方案已创建", ...result }, 201);
  },
);
