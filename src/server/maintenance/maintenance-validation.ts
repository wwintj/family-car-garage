import { z } from "zod";

import { isBusinessDate } from "@/lib/business-date";
import {
  MAINTENANCE_ACTIONS,
  MAINTENANCE_DATE_PRECISIONS,
  MAINTENANCE_EVENT_KINDS,
  MAINTENANCE_RULE_CATEGORIES,
  MAINTENANCE_RULE_KINDS,
  MAX_IMPORT_CHARS,
} from "@/lib/maintenance-types";
import {
  DEFAULT_REMINDER_DAYS,
  DEFAULT_REMINDER_KM,
  MAX_REMINDER_DAYS,
  MAX_REMINDER_KM,
  formatOffsets,
  parseOffsets,
} from "@/lib/maintenance-reminders";

export const maintenanceIdSchema = z
  .string()
  .regex(/^[a-z0-9]{1,30}$/, "ID 格式不正确");

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function optionalText(max: number) {
  return z
    .string()
    .max(max, `不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), "包含无效字符")
    .transform((value) => value.trim() || null)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

function requiredText(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `请填写${label}`)
    .max(max, `${label}不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), `${label}包含无效字符`);
}

function optionalInterval(max: number, label: string) {
  return z
    .number({ error: `${label}必须是数字` })
    .int(`${label}必须是整数`)
    .min(1, `${label}至少为 1`)
    .max(max, `${label}不能超过 ${max}`)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

export const businessDateSchema = z
  .string()
  .refine((value) => isBusinessDate(value), "日期无效（格式 YYYY-MM-DD）");

/** Decimal string, at most one decimal place, like the odometer elsewhere. */
export const odometerSchema = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d)?$/, "里程格式不正确（最多一位小数）")
  .nullable()
  .optional()
  .transform((value) => value || null);

/** "90, 30,7,0" → "90,30,7,0"; empty means no reminders that way. */
function reminderOffsets(max: number, fallback: string) {
  return z
    .string()
    .max(100, "提醒档位过长")
    .optional()
    .transform((value, context) => {
      const parsed = parseOffsets(value ?? fallback, max);
      if (!parsed.ok) {
        context.addIssue({ code: "custom", message: parsed.message });
        return z.NEVER;
      }
      return formatOffsets(parsed.offsets);
    });
}

export const ruleFieldsSchema = z
  .object({
    itemName: requiredText(100, "项目名称"),
    action: z.enum(MAINTENANCE_ACTIONS),
    kind: z.enum(MAINTENANCE_RULE_KINDS),
    category: z.enum(MAINTENANCE_RULE_CATEGORIES),
    firstIntervalKm: optionalInterval(1_000_000, "首次里程周期"),
    firstIntervalMonths: optionalInterval(600, "首次时间周期"),
    intervalKm: optionalInterval(1_000_000, "里程周期"),
    intervalMonths: optionalInterval(600, "时间周期"),
    condition: optionalText(500),
    notes: optionalText(1000),
    reminderDays: reminderOffsets(MAX_REMINDER_DAYS, DEFAULT_REMINDER_DAYS),
    reminderKm: reminderOffsets(MAX_REMINDER_KM, DEFAULT_REMINDER_KM),
  })
  .superRefine((rule, context) => {
    const hasRegular = rule.intervalKm !== null || rule.intervalMonths !== null;
    const hasFirst =
      rule.firstIntervalKm !== null || rule.firstIntervalMonths !== null;

    if (rule.kind === "INTERVAL" && !hasRegular) {
      context.addIssue({
        code: "custom",
        message: "按周期的规则至少要有时间或里程周期",
        path: ["intervalMonths"],
      });
    }

    if (rule.kind === "CONDITION") {
      if (hasRegular || hasFirst) {
        context.addIssue({
          code: "custom",
          message: "按状态检查的规则不能设置周期",
          path: ["kind"],
        });
      }

      if (rule.condition === null) {
        context.addIssue({
          code: "custom",
          message: "请填写检查条件",
          path: ["condition"],
        });
      }
    }

    if (rule.kind === "CBS" && hasFirst) {
      context.addIssue({
        code: "custom",
        message: "CBS 规则以车辆显示为准，不设首次周期",
        path: ["kind"],
      });
    }
  });
export type RuleFields = z.infer<typeof ruleFieldsSchema>;

export const createRuleSchema = z.object({
  fields: ruleFieldsSchema,
  ruleDraftId: maintenanceIdSchema
    .nullable()
    .optional()
    .transform((value) => value ?? null),
});

export const updateRuleSchema = z.object({
  fields: ruleFieldsSchema,
  isActive: z.boolean(),
  changeReason: requiredText(500, "修改原因"),
});

const eventFields = {
  kind: z.enum(MAINTENANCE_EVENT_KINDS),
  datePrecision: z.enum(MAINTENANCE_DATE_PRECISIONS),
  performedOn: z
    .string()
    .nullable()
    .optional()
    .transform((value) => value || null),
  odometerKm: odometerSchema,
  notes: optionalText(1000),
};

/**
 * The date is entered with its precision: "YYYY-MM-DD" for DAY, "YYYY-MM"
 * for MONTH, "YYYY" for YEAR and nothing for UNKNOWN. It is stored as the
 * first day of that range.
 */
export function normalizePerformedOn(
  precision: (typeof MAINTENANCE_DATE_PRECISIONS)[number],
  value: string | null,
): { ok: true; date: string | null } | { ok: false; message: string } {
  if (precision === "UNKNOWN") {
    return value
      ? { ok: false, message: "日期未知时不要填写日期" }
      : { ok: true, date: null };
  }

  if (!value) {
    return { ok: false, message: "请填写日期" };
  }

  const patterns = {
    DAY: /^\d{4}-\d{2}-\d{2}$/,
    MONTH: /^\d{4}-\d{2}$/,
    YEAR: /^\d{4}$/,
  } as const;
  const suffix = { DAY: "", MONTH: "-01", YEAR: "-01-01" } as const;
  const formats = {
    DAY: "YYYY-MM-DD",
    MONTH: "YYYY-MM",
    YEAR: "YYYY",
  } as const;

  if (
    !patterns[precision].test(value) ||
    !isBusinessDate(`${value}${suffix[precision]}`)
  ) {
    return { ok: false, message: `日期格式应为 ${formats[precision]}` };
  }

  return { ok: true, date: `${value}${suffix[precision]}` };
}

function withNormalizedDate<
  T extends {
    datePrecision: (typeof MAINTENANCE_DATE_PRECISIONS)[number];
    performedOn: string | null;
  },
>(value: T, context: z.RefinementCtx): T {
  const result = normalizePerformedOn(value.datePrecision, value.performedOn);

  if (!result.ok) {
    context.addIssue({
      code: "custom",
      message: result.message,
      path: ["performedOn"],
    });
    return z.NEVER;
  }

  return { ...value, performedOn: result.date };
}

export const createEventSchema = z
  .object({
    ruleId: maintenanceIdSchema,
    serviceRecordId: maintenanceIdSchema
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    ...eventFields,
  })
  .transform(withNormalizedDate)
  .refine((event) => event.performedOn !== null || event.odometerKm !== null, {
    message: "日期和里程不能都未知",
    path: ["odometerKm"],
  });
export type CreateEventInput = z.infer<typeof createEventSchema>;

export const correctEventSchema = z
  .object({
    ...eventFields,
    isVoided: z.boolean(),
    correctionReason: requiredText(500, "更正原因"),
  })
  .transform(withNormalizedDate)
  .refine(
    (event) =>
      event.isVoided || event.performedOn !== null || event.odometerKm !== null,
    {
      message: "日期和里程不能都未知",
      path: ["odometerKm"],
    },
  );
export type CorrectEventInput = z.infer<typeof correctEventSchema>;

export const createCbsReadingSchema = z
  .object({
    ruleId: maintenanceIdSchema,
    observedOn: businessDateSchema,
    dueOn: businessDateSchema
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    remainingKm: z
      .number()
      .int("剩余里程必须是整数")
      .min(-100_000, "剩余里程不合理")
      .max(1_000_000, "剩余里程不合理")
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    odometerKm: odometerSchema,
    notes: optionalText(500),
  })
  .superRefine((reading, context) => {
    if (reading.dueOn === null && reading.remainingKm === null) {
      context.addIssue({
        code: "custom",
        message: "请至少填写到期日或剩余里程",
        path: ["dueOn"],
      });
    }
  });
export type CreateCbsReadingInput = z.infer<typeof createCbsReadingSchema>;

export const importSchema = z.object({
  mode: z.enum(["preview", "commit"]),
  csv: z
    .string()
    .min(1, "请粘贴 CSV 内容")
    .max(MAX_IMPORT_CHARS, "CSV 内容太长"),
});
