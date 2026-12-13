import { updateChannel } from "@/server/notify/notify-management";
import {
  notifyJson,
  readJsonBody,
  validationFailure,
  withNotifyRoute,
} from "@/server/notify/notify-http";
import {
  channelIdSchema,
  updateChannelSchema,
} from "@/server/notify/notify-validation";

type RouteContext = { params: Promise<{ channelId: string }> };

export const PATCH = withNotifyRoute<RouteContext>(
  { failureMessage: "暂时无法保存通知渠道，请稍后重试" },
  async ({ request, actor, context }) => {
    const id = channelIdSchema.safeParse((await context.params).channelId);
    if (!id.success) return notifyJson({ message: "渠道不存在" }, 404);
    const parsed = updateChannelSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return validationFailure(parsed.error.issues);
    const channel = await updateChannel(actor, id.data, parsed.data);
    return notifyJson({ message: "已保存", channel }, 200);
  },
);
