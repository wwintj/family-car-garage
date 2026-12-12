import { addServiceCoverages } from "@/server/warranty/warranty-management";
import {
  readJsonBody,
  validationFailure,
  withWarrantyRoute,
  warrantyJson,
} from "@/server/warranty/warranty-http";
import {
  addCoveragesSchema,
  recordIdSchema,
} from "@/server/warranty/warranty-validation";

type RouteContext = { params: Promise<{ recordId: string }> };

export const POST = withWarrantyRoute<RouteContext>(
  { adminOnly: false, failureMessage: "暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const recordId = recordIdSchema.safeParse(params.recordId);
    if (!recordId.success) {
      return warrantyJson({ message: "记录不存在" }, 404);
    }

    const parsed = addCoveragesSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await addServiceCoverages(
      actor,
      recordId.data,
      parsed.data.coverages,
    );
    return warrantyJson({ message: "费用承担已记录", ...result }, 201);
  },
);
