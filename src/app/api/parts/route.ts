import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { createPart } from "@/server/inventory/inventory-management";
import { createPartSchema } from "@/server/inventory/inventory-validation";

export const POST = withInventoryRoute<unknown>(
  { adminOnly: false, failureMessage: "零件暂时无法保存，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createPartSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createPart(actor, parsed.data);
    return inventoryJson({ message: "零件已创建", ...result }, 201);
  },
);
