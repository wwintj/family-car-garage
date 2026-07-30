import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { z } from "zod";

function optionalText(label: string, maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label}不能超过 ${maxLength} 个字符`)
    .transform((value) => value || null)
    .nullable()
    .optional()
    .default(null);
}

function decimalString(options: {
  label: string;
  integerDigits: number;
  scale: number;
}) {
  const pattern = new RegExp(
    `^\\d{1,${options.integerDigits}}(?:\\.\\d{1,${options.scale}})?$`,
  );

  return z
    .string()
    .regex(pattern, `${options.label}格式不正确`)
    .refine((value) => {
      if (!pattern.test(value)) {
        return false;
      }

      return new Prisma.Decimal(value).greaterThanOrEqualTo(0);
    }, `${options.label}不能为负数`);
}

const occurredAtSchema = z
  .string()
  .datetime({ offset: true, message: "发生时间格式不正确" })
  .transform((value) => new Date(value))
  .refine(
    (value) => value.getTime() <= Date.now() + 5 * 60 * 1_000,
    "发生时间不能晚于当前时间 5 分钟以上",
  );

const optionalOccurredAtSchema = occurredAtSchema
  .nullable()
  .optional()
  .default(null);

const optionalOdometerSchema = decimalString({
  label: "当前里程",
  integerDigits: 9,
  scale: 1,
})
  .nullable()
  .optional()
  .default(null);

const serviceSnapshotFields = {
  type: z.enum(["MAINTENANCE", "REPAIR"]),
  odometerKm: optionalOdometerSchema,
  title: z
    .string()
    .trim()
    .min(1, "请填写项目名称")
    .max(120, "项目名称不能超过 120 个字符"),
  totalCost: decimalString({
    label: "总费用",
    integerDigits: 10,
    scale: 2,
  }),
  providerName: optionalText("服务商或维修厂", 120),
  locationName: optionalText("地点", 160),
  description: optionalText("维修或保养详情", 5_000),
  notes: optionalText("备注", 2_000),
};

export const createServiceRecordSchema = z
  .object({
    ...serviceSnapshotFields,
    occurredAt: optionalOccurredAtSchema,
  })
  .strict();

export const correctServiceRecordSchema = z
  .object({
    ...serviceSnapshotFields,
    occurredAt: occurredAtSchema,
    correctionReason: z
      .string()
      .trim()
      .min(1, "请填写更正原因")
      .max(500, "更正原因不能超过 500 个字符"),
  })
  .strict();

export const serviceVehicleIdSchema = z.string().trim().min(1).max(30);
export const serviceRecordIdSchema = z.string().trim().min(1).max(30);

export type CreateServiceRecordInput = z.infer<
  typeof createServiceRecordSchema
>;
export type CorrectServiceRecordInput = z.infer<
  typeof correctServiceRecordSchema
>;
