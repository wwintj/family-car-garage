import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { reverseOperation } from "@/server/inventory/inventory-management";
import {
  inventoryIdSchema,
  reverseOperationSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ operationId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法冲销，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const operationId = inventoryIdSchema.safeParse(params.operationId);
    if (!operationId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = reverseOperationSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await reverseOperation(actor, operationId.data, parsed.data);
    return inventoryJson(
      { message: result.replayed ? "这次冲销已经记录过" : "已冲销", ...result },
      result.replayed ? 200 : 201,
    );
  },
);
