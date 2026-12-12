import { correctWorkOrderInfo } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  correctInfoSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ recordId: string }> };

export const POST = withWorkOrderRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法更正，请稍后重试" },
  async ({ request, actor, context }) => {
    const recordId = workOrderIdSchema.safeParse(
      (await context.params).recordId,
    );
    if (!recordId.success) {
      return workOrderJson({ message: "工单不存在" }, 404);
    }

    const parsed = correctInfoSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await correctWorkOrderInfo(
      actor,
      recordId.data,
      parsed.data,
    );
    return workOrderJson({ message: "工单信息已更正", ...result }, 201);
  },
);
