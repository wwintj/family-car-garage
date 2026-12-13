import { createChannel } from "@/server/notify/notify-management";
import {
  notifyJson,
  readJsonBody,
  validationFailure,
  withNotifyRoute,
} from "@/server/notify/notify-http";
import { getNotifyChannelsPage } from "@/server/notify/notify-queries";
import { createChannelSchema } from "@/server/notify/notify-validation";

export const GET = withNotifyRoute<unknown>(
  { failureMessage: "暂时无法读取通知渠道，请稍后重试", readOnly: true },
  async ({ viewer }) => {
    const page = await getNotifyChannelsPage(viewer);
    return notifyJson({ ...page }, 200);
  },
);

export const POST = withNotifyRoute<unknown>(
  { failureMessage: "暂时无法添加通知渠道，请稍后重试" },
  async ({ request, actor }) => {
    const parsed = createChannelSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return validationFailure(parsed.error.issues);
    const result = await createChannel(actor, parsed.data);
    return notifyJson({ message: "已添加通知渠道", ...result }, 201);
  },
);
