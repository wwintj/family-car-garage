import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { updateBatchLocation } from "@/server/inventory/inventory-management";
import {
  batchLocationSchema,
  inventoryIdSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ partId: string; batchId: string }> };

export const PATCH = withInventoryRoute<RouteContext>(
  { adminOnly: false, failureMessage: "存放位置暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const partId = inventoryIdSchema.safeParse(params.partId);
    if (!partId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }
    const batchId = inventoryIdSchema.safeParse(params.batchId);
    if (!batchId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = batchLocationSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateBatchLocation(
      actor,
      partId.data,
      batchId.data,
      parsed.data.location,
    );
    return inventoryJson({ message: "存放位置已更新", ...result }, 200);
  },
);
