import { voidServiceCoverage } from "@/server/warranty/warranty-management";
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

type RouteContext = { params: Promise<{ coverageId: string }> };

export const POST = withWarrantyRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法作废，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const coverageId = recordIdSchema.safeParse(params.coverageId);
    if (!coverageId.success) {
      return warrantyJson({ message: "记录不存在" }, 404);
    }

    const parsed = voidSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await voidServiceCoverage(
      actor,
      coverageId.data,
      parsed.data.reason,
    );
    return warrantyJson({ message: "已作废", ...result }, 200);
  },
);
