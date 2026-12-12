import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { createPurchase } from "@/server/inventory/inventory-management";
import { createPurchaseSchema } from "@/server/inventory/inventory-validation";

export const POST = withInventoryRoute<unknown>(
  { adminOnly: false, failureMessage: "采购暂时无法保存，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createPurchaseSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createPurchase(actor, parsed.data);
    return inventoryJson(
      {
        message: result.replayed ? "这笔采购已经保存过" : "采购已保存并入库",
        ...result,
      },
      result.replayed ? 200 : 201,
    );
  },
);
