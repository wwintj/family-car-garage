import { applyModificationConfig } from "@/server/modifications/modification-management";
import {
  readJsonBody,
  validationFailure,
  withModificationRoute,
  modificationJson,
} from "@/server/modifications/modification-http";
import {
  applyConfigSchema,
  modificationIdSchema,
} from "@/server/modifications/modification-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; projectId: string }>;
};

export const POST = withModificationRoute<RouteContext>(
  { adminOnly: true, failureMessage: "配置暂时无法更新，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = modificationIdSchema.safeParse(params.vehicleId);
    const projectId = modificationIdSchema.safeParse(params.projectId);
    if (!vehicleId.success || !projectId.success) {
      return modificationJson({ message: "记录不存在" }, 404);
    }

    const parsed = applyConfigSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await applyModificationConfig(
      actor,
      vehicleId.data,
      projectId.data,
      parsed.data,
    );
    return modificationJson({ message: "当前配置已更新", ...result }, 201);
  },
);
