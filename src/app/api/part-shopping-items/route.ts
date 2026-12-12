import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { createShoppingItem } from "@/server/inventory/inventory-management";
import { createShoppingItemSchema } from "@/server/inventory/inventory-validation";

export const POST = withInventoryRoute<unknown>(
  { adminOnly: false, failureMessage: "暂时无法加入清单，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createShoppingItemSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createShoppingItem(actor, parsed.data);
    return inventoryJson({ message: "已加入采购准备清单", ...result }, 201);
  },
);
