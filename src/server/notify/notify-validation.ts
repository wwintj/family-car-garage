import { z } from "zod";

const label = z
  .string()
  .trim()
  .min(1, "请填写名称")
  .max(60, "名称最多 60 个字");
const showDetails = z.boolean().default(false);

export const createChannelSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("BARK"),
    label,
    showDetails,
    serverUrl: z
      .string()
      .trim()
      .max(300, "地址太长")
      .default("https://api.day.app"),
    deviceKey: z
      .string()
      .trim()
      .min(1, "请填写设备密钥")
      .max(64, "设备密钥太长"),
  }),
  z.strictObject({
    kind: z.literal("WECOM_BOT"),
    label,
    showDetails,
    url: z.string().trim().min(1, "请填写地址").max(300, "地址太长"),
  }),
  z.strictObject({
    kind: z.literal("WEBHOOK"),
    label,
    showDetails,
    url: z.string().trim().min(1, "请填写地址").max(500, "地址太长"),
  }),
  z.strictObject({
    kind: z.literal("WEB_PUSH"),
    label,
    showDetails,
    subscription: z.object({
      endpoint: z.string().trim().min(1).max(1000, "订阅地址太长"),
      keys: z.object({
        p256dh: z.string().trim().min(1).max(200),
        auth: z.string().trim().min(1).max(50),
      }),
    }),
  }),
]);
export type CreateChannelInput = z.infer<typeof createChannelSchema>;

export const updateChannelSchema = z
  .strictObject({
    showDetails: z.boolean().optional(),
    resume: z.literal(true).optional(),
  })
  .refine(
    (value) => value.showDetails !== undefined || value.resume !== undefined,
    "没有需要保存的变化",
  );

export const revokePushSchema = z.strictObject({
  endpoint: z.string().trim().min(1).max(1000),
});

export const channelIdSchema = z
  .string()
  .regex(/^[a-z0-9]{20,30}$/, "ID 格式不正确");
