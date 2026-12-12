import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { voidInstallation } from "@/server/inventory/inventory-management";
import {
  inventoryIdSchema,
  voidSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ installationId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法作废，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const installationId = inventoryIdSchema.safeParse(params.installationId);
    if (!installationId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = voidSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await voidInstallation(
      actor,
      installationId.data,
      parsed.data.reason,
    );
    return inventoryJson({ message: "安装记录已作废", ...result }, 200);
  },
);
