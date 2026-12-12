import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import { createMaintenanceRule } from "@/server/maintenance/maintenance-management";
import {
  maintenanceIdSchema,
  createRuleSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withMaintenanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "规则暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).vehicleId);

    if (!id.success) {
      return maintenanceJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createRuleSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createMaintenanceRule(actor, id.data, parsed.data);
    return maintenanceJson({ message: "规则已创建", ...result }, 201);
  },
);
