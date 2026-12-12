import { z } from "zod";

import { isBusinessDate } from "@/lib/business-date";
import {
  DecimalFormatError,
  MAX_MONEY,
  MONEY_SCALE,
  compareDecimal,
  normalizeDecimal,
} from "@/lib/inventory-math";
import {
  CLAIM_STATUSES,
  COVERAGE_KINDS,
  MAX_COVERAGES_PER_RECORD,
  MAX_PACKAGE_ITEMS,
  WARRANTY_KINDS,
  type ClaimStatusName,
  type CoverageKindName,
  type WarrantyKindName,
} from "@/lib/warranty-types";

export const recordIdSchema = z
  .string()
  .regex(/^[a-z0-9]{1,30}$/, "ID 格式不正确");

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function optionalText(max: number) {
  return z
    .string()
    .max(max, `不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), "包含无效字符")
    .transform((value) => value.trim() || null)
    .nullable()
    .optional()
    .transform((value) => value ?? null);
}

export function requiredText(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `请填写${label}`)
    .max(max, `${label}不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), `${label}包含无效字符`);
}

export const optionalId = recordIdSchema
  .nullable()
  .optional()
  .transform((value) => value ?? null);

export const businessDateSchema = z
  .string()
  .refine((value) => isBusinessDate(value), "日期无效（格式 YYYY-MM-DD）");

export const optionalDate = businessDateSchema
  .nullable()
  .optional()
  .transform((value) => value || null);

/** Optional non-negative decimal normalised to the column scale. */
export function optionalDecimal(options: {
  scale: number;
  label: string;
  max: string;
}) {
  return z
    .union([z.string(), z.number()])
    .nullable()
    .optional()
    .transform((value, context) => {
      if (value === null || value === undefined) return null;
      const text = String(value).trim();
      if (text === "") return null;
      let normalized: string;
      try {
        normalized = normalizeDecimal(text, options.scale);
      } catch (error) {
        context.addIssue({
          code: "custom",
          message:
            error instanceof DecimalFormatError
              ? `${options.label}最多 ${options.scale} 位小数`
              : `${options.label}格式不正确`,
        });
        return z.NEVER;
      }
      if (compareDecimal(normalized, "0", options.scale) < 0) {
        context.addIssue({
          code: "custom",
          message: `${options.label}不能小于 0`,
        });
        return z.NEVER;
      }
      if (compareDecimal(normalized, options.max, options.scale) > 0) {
        context.addIssue({ code: "custom", message: `${options.label}过大` });
        return z.NEVER;
      }
      return normalized;
    });
}

export const optionalMoney = (label: string) =>
  optionalDecimal({ scale: MONEY_SCALE, label, max: MAX_MONEY });
export const optionalKm = (label: string) =>
  optionalDecimal({ scale: 1, label, max: "9999999.9" });

const confirmation = z.enum(["CONFIRMED", "UNCONFIRMED"]);
const reason = requiredText(500, "修改原因");

// ---------------------------------------------------------------- warranty

export const policyFieldsSchema = z
  .object({
    kind: z.enum(WARRANTY_KINDS as [WarrantyKindName, ...WarrantyKindName[]]),
    title: requiredText(120, "名称"),
    provider: optionalText(120),
    contractNumber: optionalText(60),
    startsOn: optionalDate,
    endsOn: optionalDate,
    startOdometerKm: optionalKm("开始里程"),
    endOdometerKm: optionalKm("截止里程"),
    coverage: optionalText(5_000),
    exclusions: optionalText(5_000),
    confirmation,
    confirmationNote: optionalText(300),
    attachmentId: optionalId,
    notes: optionalText(2_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.startsOn && value.endsOn && value.endsOn < value.startsOn) {
      context.addIssue({
        code: "custom",
        path: ["endsOn"],
        message: "结束日期不能早于开始日期",
      });
    }
    if (
      value.startOdometerKm !== null &&
      value.endOdometerKm !== null &&
      compareDecimal(value.endOdometerKm, value.startOdometerKm, 1) < 0
    ) {
      context.addIssue({
        code: "custom",
        path: ["endOdometerKm"],
        message: "截止里程不能小于开始里程",
      });
    }
    if (value.confirmation === "CONFIRMED" && !value.confirmationNote) {
      context.addIssue({
        code: "custom",
        path: ["confirmationNote"],
        message: "标为“已核对合同”时请写明依据（例如合同页码）",
      });
    }
  });
export type PolicyFields = z.infer<typeof policyFieldsSchema>;

export const createPolicySchema = z
  .object({ fields: policyFieldsSchema })
  .strict();
export const updatePolicySchema = z
  .object({ fields: policyFieldsSchema, reason })
  .strict();
export const voidSchema = z
  .object({ reason: requiredText(500, "作废原因") })
  .strict();

// ---------------------------------------------------------------- packages

export const packageFieldsSchema = z
  .object({
    name: requiredText(120, "套餐名称"),
    provider: optionalText(120),
    purchasedOn: optionalDate,
    pricePaid: optionalMoney("实付金额"),
    validFrom: optionalDate,
    validUntil: optionalDate,
    mileageLimitKm: optionalKm("里程上限"),
    confirmation,
    attachmentId: optionalId,
    notes: optionalText(2_000),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.validFrom &&
      value.validUntil &&
      value.validUntil < value.validFrom
    ) {
      context.addIssue({
        code: "custom",
        path: ["validUntil"],
        message: "有效期结束不能早于开始",
      });
    }
  });
export type PackageFields = z.infer<typeof packageFieldsSchema>;

const packageItemSchema = z
  .object({
    name: requiredText(80, "权益名称"),
    quantity: z
      .number()
      .int("次数须为整数")
      .min(1, "次数至少 1")
      .max(999, "次数最多 999"),
  })
  .strict();

export const createPackageSchema = z
  .object({
    fields: packageFieldsSchema,
    items: z
      .array(packageItemSchema)
      .min(1, "至少填写一项权益")
      .max(MAX_PACKAGE_ITEMS, `权益最多 ${MAX_PACKAGE_ITEMS} 项`)
      .superRefine((items, context) => {
        const names = new Set<string>();
        items.forEach((item, index) => {
          if (names.has(item.name)) {
            context.addIssue({
              code: "custom",
              path: [index, "name"],
              message: "权益名称不能重复",
            });
          }
          names.add(item.name);
        });
      }),
  })
  .strict();
export const updatePackageSchema = z
  .object({ fields: packageFieldsSchema, reason })
  .strict();

// ---------------------------------------------------------------- claims

const claimStatus = z.enum(
  CLAIM_STATUSES as [ClaimStatusName, ...ClaimStatusName[]],
);

export const createClaimSchema = z
  .object({
    policyId: optionalId,
    serviceRecordId: optionalId,
    reportedOn: businessDateSchema,
    issue: requiredText(500, "问题描述"),
    status: claimStatus,
    approvedAmount: optionalMoney("批准金额"),
    ownerPaid: optionalMoney("自付金额"),
    notes: optionalText(2_000),
  })
  .strict();
export type CreateClaimInput = z.infer<typeof createClaimSchema>;

export const updateClaimSchema = z
  .object({
    reportedOn: businessDateSchema,
    issue: requiredText(500, "问题描述"),
    status: claimStatus,
    approvedAmount: optionalMoney("批准金额"),
    ownerPaid: optionalMoney("自付金额"),
    notes: optionalText(2_000),
  })
  .strict();
export type UpdateClaimInput = z.infer<typeof updateClaimSchema>;

// ---------------------------------------------------------------- coverage

export const coverageInputSchema = z
  .object({
    serviceItemId: optionalId,
    kind: z.enum(COVERAGE_KINDS as [CoverageKindName, ...CoverageKindName[]]),
    packageItemId: optionalId,
    policyId: optionalId,
    claimId: optionalId,
    quantity: z
      .number()
      .int("次数须为整数")
      .min(1, "次数至少 1")
      .max(99, "次数最多 99")
      .optional()
      .transform((value) => value ?? 1),
    estimatedValue: optionalMoney("原价估值"),
    notes: optionalText(300),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.kind === "PACKAGE") !== (value.packageItemId !== null)) {
      context.addIssue({
        code: "custom",
        path: ["packageItemId"],
        message: "套餐抵扣需要选择套餐权益",
      });
    }
    if (value.kind === "WARRANTY" && !value.policyId && !value.claimId) {
      context.addIssue({
        code: "custom",
        path: ["policyId"],
        message: "质保免费需要选择质保或索赔",
      });
    }
    if (value.kind !== "WARRANTY" && (value.policyId || value.claimId)) {
      context.addIssue({
        code: "custom",
        path: ["policyId"],
        message: "只有质保免费可以关联质保或索赔",
      });
    }
    if (value.kind !== "PACKAGE" && value.quantity !== 1) {
      context.addIssue({
        code: "custom",
        path: ["quantity"],
        message: "只有套餐抵扣可以填写次数",
      });
    }
  });
export type CoverageInput = z.infer<typeof coverageInputSchema>;

export const addCoveragesSchema = z
  .object({
    coverages: z
      .array(coverageInputSchema)
      .min(1, "至少填写一项")
      .max(MAX_COVERAGES_PER_RECORD, `最多 ${MAX_COVERAGES_PER_RECORD} 项`),
  })
  .strict();
