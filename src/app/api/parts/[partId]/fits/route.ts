import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { setPartFit } from "@/server/inventory/inventory-management";
import {
  fitSchema,
  inventoryIdSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ partId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: false, failureMessage: "适配信息暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const partId = inventoryIdSchema.safeParse(params.partId);
    if (!partId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = fitSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await setPartFit(actor, partId.data, parsed.data);
    return inventoryJson({ message: "适配信息已记录", ...result }, 201);
  },
);
