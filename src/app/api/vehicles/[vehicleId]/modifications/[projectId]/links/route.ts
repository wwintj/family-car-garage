import { addModificationLink } from "@/server/modifications/modification-management";
import {
  readJsonBody,
  validationFailure,
  withModificationRoute,
  modificationJson,
} from "@/server/modifications/modification-http";
import {
  addLinkSchema,
  modificationIdSchema,
} from "@/server/modifications/modification-validation";

type RouteContext = {
  params: Promise<{ vehicleId: string; projectId: string }>;
};

export const POST = withModificationRoute<RouteContext>(
  { adminOnly: false, failureMessage: "暂时无法关联，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const vehicleId = modificationIdSchema.safeParse(params.vehicleId);
    const projectId = modificationIdSchema.safeParse(params.projectId);
    if (!vehicleId.success || !projectId.success) {
      return modificationJson({ message: "记录不存在" }, 404);
    }

    const parsed = addLinkSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await addModificationLink(
      actor,
      vehicleId.data,
      projectId.data,
      parsed.data,
    );
    return modificationJson({ message: "已关联", ...result }, 201);
  },
);
