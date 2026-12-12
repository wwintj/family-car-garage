import {
  knowledgeJson,
  readJsonBody,
  validationFailure,
  withKnowledgeRoute,
} from "@/server/knowledge/knowledge-http";
import { markNotificationsRead } from "@/server/reminders/reminder-management";
import { markReadSchema } from "@/server/reminders/reminder-validation";

export const POST = withKnowledgeRoute<unknown>(
  { adminOnly: false, failureMessage: "暂时无法标记已读，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = markReadSchema.safeParse(await readJsonBody(request));

    if (!parsed.success) {
      return validationFailure(parsed.error.issues);
    }

    const result = await markNotificationsRead(actor, parsed.data);
    return knowledgeJson({ message: "已标记为已读", ...result }, 200);
  },
);
