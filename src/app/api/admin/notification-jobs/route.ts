import { triggerDeliveryJob } from "@/server/notify/notify-management";
import { notifyJson, withNotifyRoute } from "@/server/notify/notify-http";

export const POST = withNotifyRoute<unknown>(
  { adminOnly: true, failureMessage: "发送任务暂时无法运行，请稍后重试" },
  async ({ actor }) => {
    const result = await triggerDeliveryJob(actor);
    if (result.status === "BUSY") {
      return notifyJson(
        { message: "发送任务正在运行，请稍后再试", status: "BUSY" },
        409,
      );
    }
    return notifyJson(
      {
        message: `已运行：发出 ${result.counts.sent} 条，稍后重试 ${result.counts.retried} 条，失败 ${result.counts.failed} 条`,
        ...result,
      },
      200,
    );
  },
);
