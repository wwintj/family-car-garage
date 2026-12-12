import {
  maintenanceJson,
  readJsonBody,
  validationFailure,
  withMaintenanceRoute,
} from "@/server/maintenance/maintenance-http";
import {
  importMaintenanceEvents,
  previewMaintenanceImport,
} from "@/server/maintenance/maintenance-management";
import {
  importSchema,
  maintenanceIdSchema,
} from "@/server/maintenance/maintenance-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

/**
 * mode "preview" only parses and checks; mode "commit" parses and checks
 * again on the server and writes in one transaction.
 */
export const POST = withMaintenanceRoute<RouteContext>(
  { adminOnly: true, failureMessage: "补录暂时无法处理，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = maintenanceIdSchema.safeParse((await context.params).vehicleId);

    if (!id.success) {
      return maintenanceJson({ message: "车辆不存在" }, 404);
    }

    const parsed = importSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    if (parsed.data.mode === "preview") {
      const preview = await previewMaintenanceImport(
        actor,
        id.data,
        parsed.data.csv,
      );
      return maintenanceJson({ preview }, 200);
    }

    const result = await importMaintenanceEvents(
      actor,
      id.data,
      parsed.data.csv,
    );
    return maintenanceJson(
      {
        message: `已导入 ${result.imported} 条，跳过重复 ${result.skippedDuplicates} 条`,
        ...result,
      },
      201,
    );
  },
);
