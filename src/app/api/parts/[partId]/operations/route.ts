import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { recordOperation } from "@/server/inventory/inventory-management";
import {
  inventoryIdSchema,
  operationSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ partId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: false, failureMessage: "库存操作暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const partId = inventoryIdSchema.safeParse(params.partId);
    if (!partId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = operationSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await recordOperation(actor, partId.data, parsed.data);
    return inventoryJson(
      { message: result.replayed ? "这次操作已经记录过" : "已记录", ...result },
      result.replayed ? 200 : 201,
    );
  },
);
