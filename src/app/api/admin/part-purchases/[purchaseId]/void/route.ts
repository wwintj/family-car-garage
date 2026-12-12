import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { voidPurchase } from "@/server/inventory/inventory-management";
import {
  inventoryIdSchema,
  voidSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ purchaseId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法作废，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const purchaseId = inventoryIdSchema.safeParse(params.purchaseId);
    if (!purchaseId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = voidSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await voidPurchase(
      actor,
      purchaseId.data,
      parsed.data.reason,
    );
    return inventoryJson({ message: "采购已作废", ...result }, 200);
  },
);
