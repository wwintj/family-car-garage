import { z } from "zod";

import { compareBusinessDates } from "@/lib/business-date";
import { MAX_TARIFF_BANDS, validateBands } from "@/lib/tariff-estimate";
import {
  businessDateSchema,
  optionalDate,
  optionalId,
  optionalMoney,
  optionalText,
  recordIdSchema,
  requiredText,
} from "@/server/warranty/warranty-validation";

export { recordIdSchema };

export const EXPENSE_CATEGORIES = [
  "INSURANCE",
  "PARKING",
  "TOLL",
  "CAR_WASH",
  "INSPECTION",
  "TAX_FEE",
  "FINE",
  "ACCESSORY",
  "OTHER",
] as const;
export type ExpenseCategoryName = (typeof EXPENSE_CATEGORIES)[number];

const PRICE = /^\d{1,4}(\.\d{1,4})?$/;

const bandSchema = z
  .object({
    name: z.string().trim().min(1, "请填写时段名称").max(20),
    start: z.string().trim(),
    end: z.string().trim(),
    price: z.string().trim(),
  })
  .strict();

export const rateSchema = z
  .object({
    effectiveFrom: businessDateSchema,
    kind: z.enum(["FIXED", "TIME_OF_USE"]),
    fixedPrice: z.string().trim().nullable().optional().default(null),
    bands: z.array(bandSchema).max(MAX_TARIFF_BANDS).optional().default([]),
    note: optionalText(300),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.kind === "FIXED") {
      if (!value.fixedPrice || !PRICE.test(value.fixedPrice)) {
        context.addIssue({
          code: "custom",
          path: ["fixedPrice"],
          message: "请填写单价（元/kWh，最多 4 位小数）",
        });
      }
      if (value.bands.length > 0) {
        context.addIssue({
          code: "custom",
          path: ["bands"],
          message: "固定电价不需要时段",
        });
      }
      return;
    }
    if (value.fixedPrice) {
      context.addIssue({
        code: "custom",
        path: ["fixedPrice"],
        message: "峰谷分时请在各时段填写单价",
      });
    }
    for (const issue of validateBands(value.bands)) {
      context.addIssue({ code: "custom", path: ["bands"], message: issue });
    }
  });
export type RateInput = z.infer<typeof rateSchema>;

export const createTariffSchema = z
  .object({
    name: requiredText(80, "方案名称"),
    notes: optionalText(500),
    rate: rateSchema,
  })
  .strict();

export const updateTariffSchema = z
  .object({
    name: requiredText(80, "方案名称"),
    notes: optionalText(500),
    isArchived: z.boolean(),
  })
  .strict();

export const expenseFieldsSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES),
    title: requiredText(120, "名称"),
    amount: optionalMoney("金额"),
    paidOn: optionalDate,
    occurredOn: businessDateSchema,
    coverageStart: optionalDate,
    coverageEnd: optionalDate,
    payee: optionalText(120),
    attachmentId: optionalId,
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.coverageStart === null) !== (value.coverageEnd === null)) {
      context.addIssue({
        code: "custom",
        path: ["coverageEnd"],
        message: "覆盖期间需要同时填写开始和结束日期",
      });
    } else if (
      value.coverageStart &&
      value.coverageEnd &&
      compareBusinessDates(value.coverageEnd, value.coverageStart) < 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["coverageEnd"],
        message: "覆盖结束日期不能早于开始日期",
      });
    } else if (
      value.coverageStart &&
      value.coverageEnd &&
      compareBusinessDates(value.coverageStart, value.coverageEnd) !== 0 &&
      // Spreading over more than ~10 years is almost certainly a typo.
      Number(value.coverageEnd.slice(0, 4)) -
        Number(value.coverageStart.slice(0, 4)) >
        10
    ) {
      context.addIssue({
        code: "custom",
        path: ["coverageEnd"],
        message: "覆盖期间不能超过 10 年",
      });
    }
  });
export type ExpenseFields = z.infer<typeof expenseFieldsSchema>;

export const createExpenseSchema = z
  .object({ fields: expenseFieldsSchema })
  .strict();

export const correctExpenseSchema = z
  .object({
    fields: expenseFieldsSchema,
    reason: requiredText(500, "更正原因"),
  })
  .strict();

export const voidExpenseSchema = z
  .object({ reason: requiredText(500, "作废原因") })
  .strict();

export const costQuerySchema = z.object({
  basis: z.enum(["CASH", "CONSUMPTION"]).catch("CASH"),
  year: z
    .string()
    .regex(/^((19|20|21)\d{2}|all)$/)
    .nullable()
    .catch(null),
  month: z
    .string()
    .regex(/^(0?[1-9]|1[0-2])$/)
    .nullable()
    .catch(null),
  vehicleId: recordIdSchema.nullable().catch(null),
});
export type CostQuery = z.infer<typeof costQuerySchema>;
