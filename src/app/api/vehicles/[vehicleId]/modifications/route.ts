import { createModification } from "@/server/modifications/modification-management";
import {
  readJsonBody,
  validationFailure,
  withModificationRoute,
  modificationJson,
} from "@/server/modifications/modification-http";
import {
  createModificationSchema,
  modificationIdSchema,
} from "@/server/modifications/modification-validation";

type RouteContext = { params: Promise<{ vehicleId: string }> };

export const POST = withModificationRoute<RouteContext>(
  { adminOnly: false, failureMessage: "改装项目暂时无法保存，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = modificationIdSchema.safeParse(params.vehicleId);
    if (!vehicleId.success) {
      return modificationJson({ message: "记录不存在" }, 404);
    }

    const parsed = createModificationSchema.safeParse(
      await readJsonBody(request),
    );
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await createModification(
      actor,
      vehicleId.data,
      parsed.data.fields,
    );
    return modificationJson({ message: "改装项目已创建", ...result }, 201);
  },
);
