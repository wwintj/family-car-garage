import { correctWorkOrderStockLine } from "@/server/work-orders/work-order-management";
import {
  readJsonBody,
  validationFailure,
  withWorkOrderRoute,
  workOrderJson,
} from "@/server/work-orders/work-order-http";
import {
  correctStockLineSchema,
  workOrderIdSchema,
} from "@/server/work-orders/work-order-validation";

type RouteContext = { params: Promise<{ lineId: string }> };

export const POST = withWorkOrderRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法更正，请稍后重试" },
  async ({ request, actor, context }) => {
    const lineId = workOrderIdSchema.safeParse((await context.params).lineId);
    if (!lineId.success) {
      return workOrderJson({ message: "记录不存在" }, 404);
    }

    const parsed = correctStockLineSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await correctWorkOrderStockLine(
      actor,
      lineId.data,
      parsed.data,
    );
    return workOrderJson({ message: "领用数量已更正", ...result }, 201);
  },
);
