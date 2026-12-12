import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import { correctMaintenanceEvent } from "@/server/maintenance/maintenance-management";
import {
  maintenanceIdSchema,
  correctEventSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ eventId: string }> };

export const PATCH = withMaintenanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "更正暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).eventId);

    if (!id.success) {
      return maintenanceJson({ message: "记录不存在" }, 404);
    }

    const parsed = correctEventSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await correctMaintenanceEvent(actor, id.data, parsed.data);
    return maintenanceJson({ message: "更正已保存", ...result }, 200);
  },
);
