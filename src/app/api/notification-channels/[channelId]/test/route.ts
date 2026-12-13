import { NOTIFY_ERROR_LABELS } from "@/lib/notify-types";
import { testChannel } from "@/server/notify/notify-management";
import { notifyJson, withNotifyRoute } from "@/server/notify/notify-http";
import { channelIdSchema } from "@/server/notify/notify-validation";

type RouteContext = { params: Promise<{ channelId: string }> };

export const POST = withNotifyRoute<RouteContext>(
  { failureMessage: "暂时无法发送测试消息，请稍后重试" },
  async ({ actor, context }) => {
    const id = channelIdSchema.safeParse((await context.params).channelId);
    if (!id.success) return notifyJson({ message: "渠道不存在" }, 404);
    const result = await testChannel(actor, id.data);
    return result.ok
      ? notifyJson(
          { message: "测试消息已发出，请在对应设备上查看", ok: true },
          200,
        )
      : notifyJson(
          {
            message: `测试失败：${NOTIFY_ERROR_LABELS[result.code ?? ""] ?? "发送失败"}`,
            ok: false,
            code: result.code,
          },
          502,
        );
  },
);
