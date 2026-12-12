import { voidModificationLink } from "@/server/modifications/modification-management";
import {
  readJsonBody,
  validationFailure,
  withModificationRoute,
  modificationJson,
} from "@/server/modifications/modification-http";
import {
  voidLinkSchema,
  modificationIdSchema,
} from "@/server/modifications/modification-validation";

type RouteContext = { params: Promise<{ linkId: string }> };

export const POST = withModificationRoute<RouteContext>(
  { adminOnly: true, failureMessage: "暂时无法作废，请稍后重试" },
  async ({ request, actor, context }) => {
    const params = await context.params;
    const linkId = modificationIdSchema.safeParse(params.linkId);
    if (!linkId.success) {
      return modificationJson({ message: "记录不存在" }, 404);
    }

    const parsed = voidLinkSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await voidModificationLink(
      actor,
      linkId.data,
      parsed.data.reason,
    );
    return modificationJson({ message: "已作废", ...result }, 200);
  },
);
