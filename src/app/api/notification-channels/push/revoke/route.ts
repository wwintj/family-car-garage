import { revokePushEndpoint } from "@/server/notify/notify-management";
import {
  notifyJson,
  readJsonBody,
  validationFailure,
  withNotifyRoute,
} from "@/server/notify/notify-http";
import { revokePushSchema } from "@/server/notify/notify-validation";

/** Called by the browser right before logout to stop this device's push. */
export const POST = withNotifyRoute<unknown>(
  { failureMessage: "暂时无法停用本设备推送" },
  async ({ request, actor }) => {
    const parsed = revokePushSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) return validationFailure(parsed.error.issues);
    const result = await revokePushEndpoint(actor, parsed.data.endpoint);
    return notifyJson({ message: "已处理", ...result }, 200);
  },
);
