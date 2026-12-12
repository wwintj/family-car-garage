import { changeServicePackage } from "@/server/warranty/warranty-management";
import {
  readJsonBody,
  validationFailure,
  withWarrantyRoute,
  warrantyJson,
} from "@/server/warranty/warranty-http";
import {
  voidSchema,
  recordIdSchema,
} from "@/server/warranty/warranty-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; packageId: string }>;
};

export const POST = withWarrantyRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法作废，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    const packageId = recordIdSchema.safeParse(params.packageId);
    if (!vehicleId.success || !packageId.success) {
      return warrantyJson({ message: "记录不存在" }, 404);
    }

    const parsed = voidSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await changeServicePackage(
      actor,
      vehicleId.data,
      packageId.data,
      { void: true, reason: parsed.data.reason },
    );
    return warrantyJson({ message: "套餐已作废", ...result }, 200);
  },
);
