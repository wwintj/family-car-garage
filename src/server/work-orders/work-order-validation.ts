import "server-only";

import { z } from "zod";

import { businessDateOf } from "@/lib/business-date";
import {
  MAX_MONEY,
  MAX_QUANTITY,
  MONEY_SCALE,
  QUANTITY_SCALE,
  compareDecimal,
  normalizeDecimal,
} from "@/lib/inventory-math";
import { COVERAGE_KINDS, type CoverageKindName } from "@/lib/warranty-types";
import {
  WORK_ORDER_MAX_COVERAGE,
  WORK_ORDER_MAX_FILES,
  WORK_ORDER_MAX_ITEMS,
  WORK_ORDER_MAX_STOCK_LINES,
  WORK_ORDER_MAX_UPKEEP,
  WORK_ORDER_UPKEEP_KINDS,
  type WorkOrderPayload,
  type WorkOrderUpkeepKind,
} from "@/lib/work-order-types";
import {
  createServiceItemSchema,
  type CreateServiceItemInput,
} from "@/server/service-items/service-item-validation";
import {
  createServiceRecordSchema,
  type CreateServiceRecordInput,
} from "@/server/service-records/service-record-validation";
import {
  coverageInputSchema,
  type CoverageInput,
} from "@/server/warranty/warranty-validation";

export const workOrderIdSchema = z
  .string()
  .regex(/^[a-z0-9]{1,30}$/, "ID 格式不正确");

/** Control characters other than tab and line breaks. */
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function looseText(max: number) {
  return z
    .string()
    .max(max, `不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), "包含无效字符");
}

function looseOptional(max: number) {
  return looseText(max)
    .nullable()
    .transform((value) =>
      value === null || value.trim() === "" ? null : value,
    );
}

const looseId = z.string().max(30);

// ---------------------------------------------------------------- drafts

/**
 * A draft is saved as typed: shapes and lengths are checked, values are not,
 * so a half-filled order can be kept. Submitting applies the strict rules.
 */
export const workOrderPayloadSchema = z
  .object({
    type: z.enum(["MAINTENANCE", "REPAIR"]),
    occurredAt: looseOptional(40),
    odometerKm: looseOptional(20),
    title: looseText(120),
    totalCost: looseOptional(20),
    providerName: looseOptional(120),
    locationName: looseOptional(160),
    description: looseOptional(5_000),
    notes: looseOptional(2_000),
    orderNumber: looseOptional(60),
    laborHours: looseOptional(20),
    laborCost: looseOptional(20),
    items: z
      .array(
        z
          .object({
            category: z.enum(["PART", "CONSUMABLE"]),
            name: looseText(120),
            quantity: looseText(20),
            unit: looseText(20),
            totalCost: looseOptional(20),
            source: z.enum(["SERVICE_PROVIDER", "SELF_PURCHASED", "UNKNOWN"]),
            brand: looseOptional(80),
            modelNumber: looseOptional(80),
            partNumber: looseOptional(80),
            supplierName: looseOptional(120),
            purchaseUrl: looseOptional(2_048),
            notes: looseOptional(2_000),
          })
          .strict(),
      )
      .max(WORK_ORDER_MAX_ITEMS, `明细最多 ${WORK_ORDER_MAX_ITEMS} 行`),
    stock: z
      .array(
        z
          .object({
            partId: looseId,
            quantity: looseText(20),
            batchId: looseId.nullable(),
            install: z.boolean(),
            position: looseOptional(80),
            notes: looseOptional(1_000),
          })
          .strict(),
      )
      .max(
        WORK_ORDER_MAX_STOCK_LINES,
        `库存领用最多 ${WORK_ORDER_MAX_STOCK_LINES} 行`,
      ),
    upkeep: z
      .array(
        z
          .object({
            ruleId: looseId,
            kind: z.enum(WORK_ORDER_UPKEEP_KINDS),
            notes: looseOptional(1_000),
          })
          .strict(),
      )
      .max(WORK_ORDER_MAX_UPKEEP, `保养项目最多 ${WORK_ORDER_MAX_UPKEEP} 项`),
    attachmentIds: z
      .array(looseId)
      .max(WORK_ORDER_MAX_FILES, `附件最多 ${WORK_ORDER_MAX_FILES} 个`),
    coverage: z
      .array(
        z
          .object({
            itemIndex: z.number().int().min(0).max(999).nullable(),
            kind: z.enum(
              COVERAGE_KINDS as [CoverageKindName, ...CoverageKindName[]],
            ),
            packageItemId: looseId.nullable(),
            policyId: looseId.nullable(),
            claimId: looseId.nullable(),
            quantity: looseText(10),
            estimatedValue: looseOptional(20),
            notes: looseOptional(300),
          })
          .strict(),
      )
      .max(
        WORK_ORDER_MAX_COVERAGE,
        `费用承担最多 ${WORK_ORDER_MAX_COVERAGE} 项`,
      )
      .optional()
      .transform((value) => value ?? []),
  })
  .strict() satisfies z.ZodType<WorkOrderPayload, unknown>;

export const createDraftSchema = z
  .object({ payload: workOrderPayloadSchema.optional() })
  .strict();

export const saveDraftSchema = z
  .object({
    revision: z.number().int().min(1),
    payload: workOrderPayloadSchema,
  })
  .strict();

export const submitDraftSchema = z
  .object({ revision: z.number().int().min(1) })
  .strict();

export const discardDraftSchema = submitDraftSchema;

// ------------------------------------------------------------ submission

export type SubmitStockLine = {
  partId: string;
  quantity: string;
  batchId: string | null;
  install: boolean;
  position: string | null;
  notes: string | null;
};

export type SubmitUpkeep = {
  ruleId: string;
  kind: WorkOrderUpkeepKind;
  notes: string | null;
};

export type WorkOrderSubmission = {
  record: CreateServiceRecordInput & { occurredAt: Date };
  performedOn: string;
  info: {
    orderNumber: string | null;
    laborHours: string | null;
    laborCost: string | null;
  };
  items: CreateServiceItemInput[];
  stock: SubmitStockLine[];
  upkeep: SubmitUpkeep[];
  attachmentIds: string[];
  /** serviceItemId is filled in once the items exist. */
  coverage: Array<{ itemIndex: number | null; input: CoverageInput }>;
};

function boundedDecimal(
  value: string,
  options: { scale: number; max: string; positive: boolean },
): string | null {
  let normalized: string;
  try {
    normalized = normalizeDecimal(value.trim(), options.scale);
  } catch {
    return null;
  }
  const sign = compareDecimal(normalized, "0", options.scale);
  if (sign < 0 || (options.positive && sign === 0)) return null;
  if (compareDecimal(normalized, options.max, options.scale) > 0) return null;
  return normalized;
}

/**
 * The strict check before anything formal is written. Every problem is
 * reported with where it is, so the person can fix the draft and retry.
 */
export function toSubmission(
  payload: WorkOrderPayload,
): { ok: true; value: WorkOrderSubmission } | { ok: false; issues: string[] } {
  const issues: string[] = [];

  if (payload.occurredAt === null) {
    issues.push("请填写发生时间");
  }
  if (payload.totalCost === null) {
    issues.push("请填写实付总额（只算这次付出的钱，库存领用不计入）");
  }

  const record = createServiceRecordSchema.safeParse({
    type: payload.type,
    occurredAt: payload.occurredAt,
    odometerKm: payload.odometerKm,
    title: payload.title,
    totalCost: payload.totalCost ?? "",
    providerName: payload.providerName,
    locationName: payload.locationName,
    description: payload.description,
    notes: payload.notes,
  });
  if (!record.success && payload.totalCost !== null) {
    issues.push(...record.error.issues.map((issue) => issue.message));
  } else if (!record.success) {
    issues.push(
      ...record.error.issues
        .filter((issue) => issue.path[0] !== "totalCost")
        .map((issue) => issue.message),
    );
  }

  let laborHours: string | null = null;
  if (payload.laborHours !== null) {
    laborHours = boundedDecimal(payload.laborHours, {
      scale: 2,
      max: "9999.99",
      positive: false,
    });
    if (laborHours === null) issues.push("工时格式不正确（最多 2 位小数）");
  }

  let laborCost: string | null = null;
  if (payload.laborCost !== null) {
    laborCost = boundedDecimal(payload.laborCost, {
      scale: MONEY_SCALE,
      max: MAX_MONEY,
      positive: false,
    });
    if (laborCost === null) issues.push("工时费格式不正确（最多 2 位小数）");
  }

  const items: CreateServiceItemInput[] = [];
  payload.items.forEach((item, index) => {
    const parsed = createServiceItemSchema.safeParse(item);
    if (parsed.success) items.push(parsed.data);
    else
      issues.push(
        ...parsed.error.issues.map(
          (issue) => `明细第 ${index + 1} 行：${issue.message}`,
        ),
      );
  });

  const stock: SubmitStockLine[] = [];
  payload.stock.forEach((line, index) => {
    const where = `库存领用第 ${index + 1} 行`;
    if (!workOrderIdSchema.safeParse(line.partId).success) {
      issues.push(`${where}：请选择零件`);
      return;
    }
    if (
      line.batchId !== null &&
      !workOrderIdSchema.safeParse(line.batchId).success
    ) {
      issues.push(`${where}：批次无效`);
      return;
    }
    const quantity = boundedDecimal(line.quantity, {
      scale: QUANTITY_SCALE,
      max: MAX_QUANTITY,
      positive: true,
    });
    if (quantity === null) {
      issues.push(`${where}：数量须大于 0，最多 3 位小数`);
      return;
    }
    stock.push({ ...line, quantity });
  });

  const upkeep: SubmitUpkeep[] = [];
  const seenRules = new Set<string>();
  payload.upkeep.forEach((entry, index) => {
    if (!workOrderIdSchema.safeParse(entry.ruleId).success) {
      issues.push(`保养项目第 ${index + 1} 项：请选择规则`);
      return;
    }
    if (seenRules.has(entry.ruleId)) {
      issues.push(`保养项目第 ${index + 1} 项：同一规则只能记一次`);
      return;
    }
    seenRules.add(entry.ruleId);
    upkeep.push(entry);
  });

  const coverage: WorkOrderSubmission["coverage"] = [];
  payload.coverage.forEach((entry, index) => {
    const where = `费用承担第 ${index + 1} 项`;
    if (entry.itemIndex !== null && entry.itemIndex >= payload.items.length) {
      issues.push(`${where}：对应的明细不存在`);
      return;
    }
    const quantity = /^\d{1,2}$/.test(entry.quantity.trim())
      ? Number(entry.quantity.trim())
      : NaN;
    const parsed = coverageInputSchema.safeParse({
      serviceItemId: null,
      kind: entry.kind,
      packageItemId: entry.packageItemId,
      policyId: entry.policyId,
      claimId: entry.claimId,
      quantity: Number.isNaN(quantity) ? 0 : quantity,
      estimatedValue: entry.estimatedValue,
      notes: entry.notes,
    });
    if (!parsed.success) {
      issues.push(
        ...parsed.error.issues.map((issue) => `${where}：${issue.message}`),
      );
      return;
    }
    coverage.push({ itemIndex: entry.itemIndex, input: parsed.data });
  });

  const attachmentIds = [...new Set(payload.attachmentIds)];
  if (attachmentIds.some((id) => !workOrderIdSchema.safeParse(id).success)) {
    issues.push("附件无效");
  }

  if (issues.length > 0 || !record.success || record.data.occurredAt === null) {
    return {
      ok: false,
      issues: issues.length > 0 ? issues : ["请填写发生时间"],
    };
  }

  const occurredAt = record.data.occurredAt;
  return {
    ok: true,
    value: {
      record: { ...record.data, occurredAt },
      performedOn: businessDateOf(occurredAt),
      info: { orderNumber: payload.orderNumber, laborHours, laborCost },
      items,
      stock,
      upkeep,
      attachmentIds,
      coverage,
    },
  };
}

// ----------------------------------------------------------- corrections

const optionalMoneyText = z
  .string()
  .trim()
  .max(20)
  .nullable()
  .transform((value) => (value ? value : null));

export const correctInfoSchema = z
  .object({
    orderNumber: z
      .string()
      .trim()
      .max(60, "工单编号不能超过 60 字")
      .refine((value) => !CONTROL_CHARS.test(value), "包含无效字符")
      .nullable()
      .transform((value) => (value ? value : null)),
    laborHours: optionalMoneyText,
    laborCost: optionalMoneyText,
    correctionReason: z
      .string()
      .trim()
      .min(1, "请填写更正原因")
      .max(500, "更正原因不能超过 500 字"),
  })
  .strict()
  .transform((input, context) => {
    const laborHours =
      input.laborHours === null
        ? null
        : boundedDecimal(input.laborHours, {
            scale: 2,
            max: "9999.99",
            positive: false,
          });
    const laborCost =
      input.laborCost === null
        ? null
        : boundedDecimal(input.laborCost, {
            scale: MONEY_SCALE,
            max: MAX_MONEY,
            positive: false,
          });
    if (input.laborHours !== null && laborHours === null) {
      context.addIssue({ code: "custom", message: "工时格式不正确" });
      return z.NEVER;
    }
    if (input.laborCost !== null && laborCost === null) {
      context.addIssue({ code: "custom", message: "工时费格式不正确" });
      return z.NEVER;
    }
    return { ...input, laborHours, laborCost };
  });
export type CorrectInfoInput = z.infer<typeof correctInfoSchema>;

export const correctStockLineSchema = z
  .object({
    quantity: z.string().trim().max(20),
    batchId: workOrderIdSchema.nullable(),
    correctionReason: z
      .string()
      .trim()
      .min(1, "请填写更正原因")
      .max(500, "更正原因不能超过 500 字"),
  })
  .strict()
  .transform((input, context) => {
    const quantity = boundedDecimal(input.quantity, {
      scale: QUANTITY_SCALE,
      max: MAX_QUANTITY,
      positive: false,
    });
    if (quantity === null) {
      context.addIssue({
        code: "custom",
        message: "数量不能为负数，最多 3 位小数（填 0 表示取消这次领用）",
      });
      return z.NEVER;
    }
    return { ...input, quantity };
  });
export type CorrectStockLineInput = z.infer<typeof correctStockLineSchema>;
