import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import { updateMaintenanceRule } from "@/server/maintenance/maintenance-management";
import {
  maintenanceIdSchema,
  updateRuleSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ ruleId: string }> };

export const PATCH = withMaintenanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "规则暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).ruleId);

    if (!id.success) {
      return maintenanceJson({ message: "规则不存在" }, 404);
    }

    const parsed = updateRuleSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await updateMaintenanceRule(actor, id.data, parsed.data);
    return maintenanceJson({ message: "规则已保存为新版本", ...result }, 200);
  },
);
