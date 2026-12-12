import { z } from "zod";

import { isSafeProductUrl } from "@/lib/inventory-math";
import {
  MANUAL_LINK_KINDS,
  MAX_CANDIDATES,
  MODIFICATION_IMPACTS,
  MODIFICATION_STATUSES,
  type ModificationImpactName,
  type ModificationStatusName,
} from "@/lib/modification-types";
import {
  CUSTOM_SPEC_KEY_PATTERN,
  VEHICLE_SPEC_CONFIRMATIONS,
  validateSpecValue,
} from "@/lib/vehicle-spec-catalog";
import {
  optionalId,
  optionalMoney,
  optionalText,
  recordIdSchema,
  requiredText,
} from "@/server/warranty/warranty-validation";

export { recordIdSchema as modificationIdSchema };

const impact = z.enum(
  MODIFICATION_IMPACTS as [ModificationImpactName, ...ModificationImpactName[]],
);

const candidateSchema = z
  .object({
    name: requiredText(120, "候选名称"),
    partId: optionalId,
    url: optionalText(2_048).refine(
      (value) => value === null || isSafeProductUrl(value),
      "链接需为 http 或 https 地址",
    ),
    estimate: optionalMoney("预估价格"),
    notes: optionalText(500),
    chosen: z
      .boolean()
      .optional()
      .transform((value) => value ?? false),
  })
  .strict();

export const modificationFieldsSchema = z
  .object({
    title: requiredText(120, "名称"),
    goal: optionalText(2_000),
    status: z.enum(
      MODIFICATION_STATUSES as [
        ModificationStatusName,
        ...ModificationStatusName[],
      ],
    ),
    budget: optionalMoney("预算"),
    candidates: z
      .array(candidateSchema)
      .max(MAX_CANDIDATES, `候选方案最多 ${MAX_CANDIDATES} 个`),
    compliance: impact,
    complianceNote: optionalText(500),
    warrantyImpact: impact,
    warrantyNote: optionalText(500),
    notes: optionalText(5_000),
  })
  .strict();
export type ModificationFieldsInput = z.infer<typeof modificationFieldsSchema>;

export const createModificationSchema = z
  .object({ fields: modificationFieldsSchema })
  .strict();
export const updateModificationSchema = z
  .object({
    fields: modificationFieldsSchema,
    reason: optionalText(500),
  })
  .strict();

export const addLinkSchema = z
  .object({
    kind: z.enum(MANUAL_LINK_KINDS),
    targetId: recordIdSchema,
    note: optionalText(300),
  })
  .strict();
export type AddLinkInput = z.infer<typeof addLinkSchema>;

export const voidLinkSchema = z
  .object({ reason: requiredText(500, "作废原因") })
  .strict();

const specKey = z
  .string()
  .max(40)
  .refine(
    (value) =>
      /^[a-zA-Z]{1,40}$/.test(value) || CUSTOM_SPEC_KEY_PATTERN.test(value),
    "参数不存在",
  );

const changeSchema = z
  .object({
    key: specKey,
    value: requiredText(500, "当前值"),
    unit: optionalText(20),
    /** Factory value to keep first when the original was never recorded. */
    originalValue: optionalText(500),
    originalUnit: optionalText(20),
  })
  .strict()
  .superRefine((value, context) => {
    const problem = validateSpecValue(value.key, value.value, value.unit);
    if (problem) {
      context.addIssue({ code: "custom", path: ["value"], message: problem });
    }
    if (value.originalValue !== null) {
      const original = validateSpecValue(
        value.key,
        value.originalValue,
        value.originalUnit,
      );
      if (original) {
        context.addIssue({
          code: "custom",
          path: ["originalValue"],
          message: `原厂值：${original}`,
        });
      }
    }
  });

export const applyConfigSchema = z
  .object({
    changes: z
      .array(changeSchema)
      .min(1, "至少填写一项")
      .max(10, "一次最多 10 项")
      .superRefine((changes, context) => {
        const keys = new Set<string>();
        changes.forEach((change, index) => {
          if (keys.has(change.key)) {
            context.addIssue({
              code: "custom",
              path: [index, "key"],
              message: "同一参数只能填一次",
            });
          }
          keys.add(change.key);
        });
      }),
    confirmation: z.enum(VEHICLE_SPEC_CONFIRMATIONS),
    reason: requiredText(500, "变更原因"),
  })
  .strict();
export type ApplyConfigInput = z.infer<typeof applyConfigSchema>;
