import { disableChannel } from "@/server/notify/notify-management";
import { notifyJson, withNotifyRoute } from "@/server/notify/notify-http";
import { channelIdSchema } from "@/server/notify/notify-validation";

type RouteContext = { params: Promise<{ channelId: string }> };

export const POST = withNotifyRoute<RouteContext>(
  { failureMessage: "暂时无法停用通知渠道，请稍后重试" },
  async ({ actor, context }) => {
    const id = channelIdSchema.safeParse((await context.params).channelId);
    if (!id.success) return notifyJson({ message: "渠道不存在" }, 404);
    await disableChannel(actor, id.data);
    return notifyJson({ message: "已停用，未发送的消息已取消" }, 200);
  },
);
