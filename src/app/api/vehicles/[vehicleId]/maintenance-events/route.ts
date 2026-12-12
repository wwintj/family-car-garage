import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import { createMaintenanceEvent } from "@/server/maintenance/maintenance-management";
import {
  maintenanceIdSchema,
  createEventSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withMaintenanceRoute<RouteContext>(
  { adminOnly: false, failureMessage: "记录暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).vehicleId);

    if (!id.success) {
      return maintenanceJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createEventSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createMaintenanceEvent(actor, id.data, parsed.data);
    return maintenanceJson({ message: "保养记录已保存", ...result }, 201);
  },
);
