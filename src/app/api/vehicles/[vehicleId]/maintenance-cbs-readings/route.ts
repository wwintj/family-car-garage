import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import { createMaintenanceCbsReading } from "@/server/maintenance/maintenance-management";
import {
  maintenanceIdSchema,
  createCbsReadingSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withMaintenanceRoute<RouteContext>(
  { adminOnly: false, failureMessage: "读数暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).vehicleId);

    if (!id.success) {
      return maintenanceJson({ message: "车辆不存在" }, 404);
    }

    const parsed = createCbsReadingSchema.safeParse(
      await readJsonBody(request),
    );

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createMaintenanceCbsReading(
      actor,
      id.data,
      parsed.data,
    );
    return maintenanceJson({ message: "CBS 读数已保存", ...result }, 201);
  },
);
