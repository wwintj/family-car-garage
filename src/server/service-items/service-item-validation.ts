import "server-only";

import { Prisma } from "@/generated/prisma/client";
import {
  CUSTOM_SERVICE_ITEM_NAME_VALUE,
  CUSTOM_SERVICE_ITEM_UNIT_VALUE,
} from "@/lib/service-item-options";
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
  allowZero: boolean;
}) {
  const pattern = new RegExp(
    `^\\d{1,${options.integerDigits}}(?:\\.\\d{1,${options.scale}})?$`,
  );

  return z
    .string()
    .regex(pattern, `${options.label}格式不正确`)
    .refine(
      (value) => {
        if (!pattern.test(value)) {
          return false;
        }

        const decimal = new Prisma.Decimal(value);
        return options.allowZero
          ? decimal.greaterThanOrEqualTo(0)
          : decimal.greaterThan(0);
      },
      `${options.label}${options.allowZero ? "不能为负数" : "必须大于 0"}`,
    );
}

const optionalPurchaseUrl = z
  .string()
  .trim()
  .max(2048, "购买链接不能超过 2048 个字符")
  .transform((value) => value || null)
  .nullable()
  .optional()
  .default(null)
  .refine((value) => {
    if (value === null) {
      return true;
    }

    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "购买链接必须是有效的 HTTP 或 HTTPS 地址");

const snapshotFields = {
  category: z.enum(["PART", "CONSUMABLE"]),
  name: z
    .string()
    .trim()
    .min(1, "请填写名称")
    .max(120, "名称不能超过 120 个字符")
    .refine(
      (value) => value !== CUSTOM_SERVICE_ITEM_NAME_VALUE,
      "请填写有效名称",
    ),
  quantity: decimalString({
    label: "数量",
    integerDigits: 7,
    scale: 3,
    allowZero: false,
  }),
  unit: z
    .string()
    .trim()
    .min(1, "请填写单位")
    .max(20, "单位不能超过 20 个字符")
    .refine(
      (value) => value !== CUSTOM_SERVICE_ITEM_UNIT_VALUE,
      "请填写有效单位",
    ),
  totalCost: z.preprocess(
    (value) => (value === "" ? null : value),
    decimalString({
      label: "总费用",
      integerDigits: 10,
      scale: 2,
      allowZero: true,
    })
      .nullable()
      .optional()
      .default(null),
  ),
  source: z.enum(["SERVICE_PROVIDER", "SELF_PURCHASED", "UNKNOWN"]),
  brand: optionalText("品牌", 80),
  modelNumber: optionalText("型号", 80),
  partNumber: optionalText("零件编号", 80),
  supplierName: optionalText("供应商", 120),
  purchaseUrl: optionalPurchaseUrl,
  notes: optionalText("备注", 2000),
};

export const createServiceItemSchema = z.object(snapshotFields).strict();

export const correctServiceItemSchema = z
  .object({
    ...snapshotFields,
    correctionReason: z
      .string()
      .trim()
      .min(1, "请填写更正原因")
      .max(500, "更正原因不能超过 500 个字符"),
  })
  .strict();

export const serviceItemVehicleIdSchema = z.string().trim().min(1).max(30);
export const serviceItemRecordIdSchema = z.string().trim().min(1).max(30);
export const serviceItemIdSchema = z.string().trim().min(1).max(30);

export type CreateServiceItemInput = z.infer<typeof createServiceItemSchema>;
export type CorrectServiceItemInput = z.infer<typeof correctServiceItemSchema>;
