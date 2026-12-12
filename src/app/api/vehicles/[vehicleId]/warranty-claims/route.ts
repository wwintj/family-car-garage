import { createWarrantyClaim } from "@/server/warranty/warranty-management";
import {
  readJsonBody,
  validationFailure,
  withWarrantyRoute,
  warrantyJson,
} from "@/server/warranty/warranty-http";
import {
  createClaimSchema,
  recordIdSchema,
} from "@/server/warranty/warranty-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withWarrantyRoute<RouteContext>(
  { adminOnly: false, failureMessage: "索赔暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    if (!vehicleId.success) {
      return warrantyJson({ message: "记录不存在" }, 404);
    }

    const parsed = createClaimSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createWarrantyClaim(
      actor,
      vehicleId.data,
      parsed.data,
    );
    return warrantyJson({ message: "索赔已登记", ...result }, 201);
  },
);
