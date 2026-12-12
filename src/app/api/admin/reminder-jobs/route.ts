import {
  knowledgeJson,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { triggerReminderJob } from "@/server/reminders/reminder-management";

export const POST = withKnowledgeRoute<unknown>(
  { adminOnly: true, failureMessage: "提醒任务暂时无法运行，请稍后重试" },
  async ({ actor }) => {
    const result = await triggerReminderJob(actor);

    if (result.status === "BUSY") {
      return knowledgeJson(
        { message: "提醒任务正在运行，请稍后再试", status: "BUSY" },
        409,
      );
    }

    return knowledgeJson(
      {
        message:
          result.status === "SUCCEEDED"
            ? `已完成：发送 ${result.counts.sent} 条提醒`
            : `部分车辆处理失败（${result.failedVehicles} 辆），下次运行会重试`,
        ...result,
      },
      200,
    );
  },
);
