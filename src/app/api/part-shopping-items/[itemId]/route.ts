import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { closeShoppingItem } from "@/server/inventory/inventory-management";
import {
  closeShoppingItemSchema,
  inventoryIdSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ itemId: string }> };

export const PATCH = withInventoryRoute<RouteContext>(
  { adminOnly: false, failureMessage: "暂时无法更新，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const itemId = inventoryIdSchema.safeParse(params.itemId);
    if (!itemId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = closeShoppingItemSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await closeShoppingItem(
      actor,
      itemId.data,
      parsed.data.status,
    );
    return inventoryJson({ message: "已更新", ...result }, 200);
  },
);
