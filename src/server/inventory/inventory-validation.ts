import { z } from "zod";

import { isBusinessDate } from "@/lib/business-date";
import {
  COST_SCALE,
  DecimalFormatError,
  MAX_MONEY,
  MAX_QUANTITY,
  MONEY_SCALE,
  QUANTITY_SCALE,
  FACTOR_SCALE,
  compareDecimal,
  isSafeProductUrl,
  normalizeDecimal,
  stockQuantityOf,
} from "@/lib/inventory-math";
import {
  FIT_STATUSES,
  INSTALLATION_ACTIONS,
  PART_CATEGORIES,
  PART_CONDITIONS,
  PART_QUALITIES,
  PURCHASE_CHANNELS,
} from "@/lib/inventory-types";

export const inventoryIdSchema = z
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

const optionalId = inventoryIdSchema
  .nullable()
  .optional()
  .transform((value) => value ?? null);

/** Client-generated UUID; the same key again replays the first result. */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    "提交编号无效，请刷新页面后重试",
  )
  .transform((value) => value.toLowerCase());

const businessDate = z
  .string()
  .refine((value) => isBusinessDate(value), "日期无效（格式 YYYY-MM-DD）");

const optionalBusinessDate = businessDate
  .nullable()
  .optional()
  .transform((value) => value || null);

/** Decimal string with bounds, normalised to the column scale. */
function decimalString(options: {
  scale: number;
  label: string;
  min: string;
  minInclusive: boolean;
  max: string;
}) {
  return z.union([z.string(), z.number()]).transform((value, context) => {
    const text = String(value).trim();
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

    const belowMin = compareDecimal(normalized, options.min, options.scale);
    if (belowMin < 0 || (belowMin === 0 && !options.minInclusive)) {
      context.addIssue({
        code: "custom",
        message: options.minInclusive
          ? `${options.label}不能小于 ${options.min}`
          : `${options.label}必须大于 ${options.min}`,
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

const positiveQuantity = (label = "数量") =>
  decimalString({
    scale: QUANTITY_SCALE,
    label,
    min: "0",
    minInclusive: false,
    max: MAX_QUANTITY,
  });

const nonNegativeQuantity = (label: string) =>
  decimalString({
    scale: QUANTITY_SCALE,
    label,
    min: "0",
    minInclusive: true,
    max: MAX_QUANTITY,
  });

const money = (label: string) =>
  decimalString({
    scale: MONEY_SCALE,
    label,
    min: "0",
    minInclusive: true,
    max: MAX_MONEY,
  });

const optionalMoney = (label: string) =>
  money(label)
    .nullable()
    .optional()
    .transform((value) => value ?? null);

const odometer = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d)?$/, "里程格式不正确（最多一位小数）")
  .nullable()
  .optional()
  .transform((value) => value || null);

export const partFieldsSchema = z.object({
  name: requiredText(120, "零件名称"),
  category: z.enum(PART_CATEGORIES),
  brand: optionalText(80),
  oemNumber: optionalText(80),
  manufacturerNumber: optionalText(80),
  specification: optionalText(300),
  stockUnit: requiredText(20, "库存单位"),
  quality: z.enum(PART_QUALITIES),
  lowStockThreshold: nonNegativeQuantity("低库存阈值")
    .nullable()
    .optional()
    .transform((value) => value ?? null),
  notes: optionalText(2000),
});
export type PartFields = z.infer<typeof partFieldsSchema>;

export const createPartSchema = z.object({ fields: partFieldsSchema });

export const updatePartSchema = z.object({
  fields: partFieldsSchema,
  isArchived: z.boolean(),
});

export const fitSchema = z
  .object({
    vehicleId: inventoryIdSchema,
    status: z.enum(FIT_STATUSES),
    evidence: optionalText(500),
  })
  .superRefine((value, context) => {
    if (value.status === "CONFIRMED" && value.evidence === null) {
      context.addIssue({
        code: "custom",
        message: "确认适配必须写明依据（例如手册页码、OEM 编号比对、实车试装）",
        path: ["evidence"],
      });
    }
  });

const purchaseLineSchema = z.object({
  partId: inventoryIdSchema,
  purchaseQuantity: positiveQuantity("购买数量"),
  purchaseUnit: requiredText(20, "购买单位"),
  unitsPerPurchaseUnit: decimalString({
    scale: FACTOR_SCALE,
    label: "换算系数",
    min: "0",
    minInclusive: false,
    max: "99999999.9999",
  })
    .optional()
    .transform((value) => value ?? "1.0000"),
  lineTotal: money("成交价"),
});

export const createPurchaseSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    channel: z.enum(PURCHASE_CHANNELS),
    channelName: optionalText(40),
    orderNumber: optionalText(80),
    productUrl: optionalText(2048).refine(
      (value) => value === null || isSafeProductUrl(value),
      "商品链接只能是 http / https 地址",
    ),
    shareCode: optionalText(500),
    sellerName: optionalText(120),
    purchasedOn: businessDate,
    paidOn: optionalBusinessDate,
    shippingFee: optionalMoney("运费"),
    condition: z.enum(PART_CONDITIONS),
    warrantyNote: optionalText(300),
    notes: optionalText(2000),
    location: optionalText(80),
    vehicleId: optionalId,
    voucherAttachmentId: optionalId,
    lines: z
      .array(purchaseLineSchema)
      .min(1, "至少要有一行明细")
      .max(50, "一次最多 50 行明细"),
  })
  .transform((value, context) => {
    const lines = [];

    for (const [index, line] of value.lines.entries()) {
      let stockQuantity: string;

      try {
        stockQuantity = stockQuantityOf(
          line.purchaseQuantity,
          line.unitsPerPurchaseUnit,
        );
      } catch {
        context.addIssue({
          code: "custom",
          message: `第 ${index + 1} 行：换算后的库存数量超过 3 位小数`,
          path: ["lines", index, "unitsPerPurchaseUnit"],
        });
        return z.NEVER;
      }

      if (compareDecimal(stockQuantity, MAX_QUANTITY, QUANTITY_SCALE) > 0) {
        context.addIssue({
          code: "custom",
          message: `第 ${index + 1} 行：数量过大`,
          path: ["lines", index],
        });
        return z.NEVER;
      }

      lines.push({ ...line, stockQuantity });
    }

    return { ...value, lines };
  })
  .superRefine((value, context) => {
    if (value.voucherAttachmentId && !value.vehicleId) {
      context.addIssue({
        code: "custom",
        message: "选择凭证前请先选择车辆（凭证是这辆车的附件）",
        path: ["voucherAttachmentId"],
      });
    }

    if (value.paidOn && value.paidOn < value.purchasedOn) {
      context.addIssue({
        code: "custom",
        message: "付款日期不能早于购买日期",
        path: ["paidOn"],
      });
    }
  });
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;

const operationBase = {
  idempotencyKey: idempotencyKeySchema,
  occurredOn: businessDate,
  notes: optionalText(1000),
};

export const operationSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ISSUE"),
    ...operationBase,
    quantity: positiveQuantity(),
    batchId: optionalId,
    vehicleId: optionalId,
    odometerKm: odometer,
  }),
  z.object({
    kind: z.literal("RETURN_FROM_USE"),
    ...operationBase,
    quantity: positiveQuantity(),
    sourceOperationId: inventoryIdSchema,
  }),
  z.object({
    kind: z.literal("RETURN_TO_SELLER"),
    ...operationBase,
    quantity: positiveQuantity(),
    batchId: inventoryIdSchema,
    refundAmount: optionalMoney("退款金额"),
    reason: optionalText(500),
  }),
  z.object({
    kind: z.literal("SCRAP"),
    ...operationBase,
    quantity: positiveQuantity(),
    batchId: optionalId,
    reason: requiredText(500, "报废原因"),
  }),
  z.object({
    kind: z.literal("OPEN_PACKAGE"),
    ...operationBase,
    batchId: inventoryIdSchema,
  }),
  z.object({
    kind: z.literal("COUNT_ADJUST"),
    ...operationBase,
    batchId: inventoryIdSchema,
    countedQuantity: nonNegativeQuantity("盘点数量"),
    reason: requiredText(500, "盘点说明"),
  }),
  z.object({
    kind: z.literal("OPENING"),
    ...operationBase,
    quantity: positiveQuantity(),
    unitCost: decimalString({
      scale: COST_SCALE,
      label: "单位成本",
      min: "0",
      minInclusive: true,
      max: "9999999999.9999",
    })
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    condition: z.enum(PART_CONDITIONS),
    location: optionalText(80),
    reason: optionalText(500),
  }),
]);
export type OperationInput = z.infer<typeof operationSchema>;

export const reverseOperationSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  reason: requiredText(500, "更正原因"),
});

export const voidSchema = z.object({ reason: requiredText(500, "作废原因") });

export const installationSchema = z.object({
  vehicleId: inventoryIdSchema,
  action: z.enum(INSTALLATION_ACTIONS),
  performedOn: businessDate,
  odometerKm: odometer,
  position: optionalText(80),
  operationId: optionalId,
  notes: optionalText(1000),
});
export type InstallationInput = z.infer<typeof installationSchema>;

export const batchLocationSchema = z.object({ location: optionalText(80) });

export const createShoppingItemSchema = z
  .object({
    partId: optionalId,
    name: optionalText(120),
    quantity: positiveQuantity()
      .nullable()
      .optional()
      .transform((value) => value ?? null),
    notes: optionalText(500),
  })
  .superRefine((value, context) => {
    if (!value.partId && !value.name) {
      context.addIssue({
        code: "custom",
        message: "请选择零件或填写名称",
        path: ["name"],
      });
    }
  });
export type CreateShoppingItemInput = z.infer<typeof createShoppingItemSchema>;

export const closeShoppingItemSchema = z.object({
  status: z.enum(["PURCHASED", "CANCELLED"]),
});
