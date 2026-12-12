import { updateWarrantyClaim } from "@/server/warranty/warranty-management";
import {
  readJsonBody,
  validationFailure,
  withWarrantyRoute,
  warrantyJson,
} from "@/server/warranty/warranty-http";
import {
  updateClaimSchema,
  recordIdSchema,
} from "@/server/warranty/warranty-validation";

type RouteContext = { params: Promise<{ vehicleId: string; claimId: string }> };

export const PATCH = withWarrantyRoute<RouteContext>(
  { adminOnly: false, failureMessage: "索赔暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = recordIdSchema.safeParse(params.vehicleId);
    const claimId = recordIdSchema.safeParse(params.claimId);
    if (!vehicleId.success || !claimId.success) {
      return warrantyJson({ message: "记录不存在" }, 404);
    }

    const parsed = updateClaimSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateWarrantyClaim(
      actor,
      vehicleId.data,
      claimId.data,
      parsed.data,
    );
    return warrantyJson({ message: "索赔已更新", ...result }, 200);
  },
);
