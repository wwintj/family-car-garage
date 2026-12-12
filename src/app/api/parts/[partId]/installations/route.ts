import {
  inventoryJson,
  readJsonBody,
  validationFailure,
  withInventoryRoute,
} from "@/server/inventory/inventory-http";
import { recordInstallation } from "@/server/inventory/inventory-management";
import {
  installationSchema,
  inventoryIdSchema,
} from "@/server/inventory/inventory-validation";

type RouteContext = { params: Promise<{ partId: string }> };

export const POST = withInventoryRoute<RouteContext>(
  { adminOnly: false, failureMessage: "安装记录暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const partId = inventoryIdSchema.safeParse(params.partId);
    if (!partId.success) {
      return inventoryJson({ message: "记录不存在" }, 404);
    }

    const parsed = installationSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await recordInstallation(actor, partId.data, parsed.data);
    return inventoryJson({ message: "已记录", ...result }, 201);
  },
);
