import { z } from "zod";

const notificationIdSchema = z
  .string()
  .regex(/^[a-z0-9]{1,30}$/, "ID 格式不正确");

/** No ids: mark everything read. */
export const markReadSchema = z.object({
  ids: z
    .array(notificationIdSchema)
    .min(1, "请选择通知")
    .max(200, "一次最多 200 条")
    .nullable()
    .optional()
    .transform((value) => value ?? null),
});

/** `--interval=<seconds>` for the looping command: 60 s to 1 day. */
export function parseIntervalSeconds(value: string | undefined): number {
  if (value === undefined) return 900;
  if (!/^\d{1,6}$/.test(value)) throw new RangeError("Invalid interval");
  const seconds = Number(value);
  if (seconds < 60 || seconds > 86_400) {
    throw new RangeError("Interval must be between 60 and 86400 seconds");
  }
  return seconds;
}
