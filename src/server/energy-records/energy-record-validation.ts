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
          : decimal.gt(0);
      },
      `${options.label}${options.allowZero ? "不能为负数" : "必须大于 0"}`,
    );
}

const requiredOccurredAtSchema = z
  .string()
  .datetime({ offset: true, message: "发生时间格式不正确" })
  .transform((value) => new Date(value))
  .refine(
    (value) => value.getTime() <= Date.now() + 5 * 60 * 1_000,
    "发生时间不能晚于当前时间 5 分钟以上",
  );

const requiredOdometerSchema = decimalString({
  label: "当前里程",
  integerDigits: 9,
  scale: 1,
  allowZero: true,
});
const requiredQuantitySchema = decimalString({
  label: "数量",
  integerDigits: 7,
  scale: 3,
  allowZero: false,
});
const requiredTotalCostSchema = decimalString({
  label: "总费用",
  integerDigits: 10,
  scale: 2,
  allowZero: true,
});

const optionalFuelOccurredAtSchema = requiredOccurredAtSchema
  .nullable()
  .optional()
  .default(null);
const optionalFuelOdometerSchema = requiredOdometerSchema
  .nullable()
  .optional()
  .default(null);
const optionalFuelQuantitySchema = requiredQuantitySchema
  .nullable()
  .optional()
  .default(null);

const optionalCommonFields = {
  stationName: optionalText("站点", 120),
  locationName: optionalText("地点", 160),
  notes: optionalText("备注", 2_000),
};

const fuelOptionalFields = {
  ...optionalCommonFields,
  fuelGrade: optionalText("油品标号", 30),
  isFullTank: z.boolean().nullable().optional().default(null),
};

const fuelCreateFields = {
  type: z.literal("FUEL"),
  occurredAt: optionalFuelOccurredAtSchema,
  odometerKm: optionalFuelOdometerSchema,
  quantity: optionalFuelQuantitySchema,
  totalCost: requiredTotalCostSchema,
  ...fuelOptionalFields,
};

const chargingFields = {
  type: z.literal("CHARGING"),
  occurredAt: requiredOccurredAtSchema,
  odometerKm: requiredOdometerSchema,
  quantity: requiredQuantitySchema,
  totalCost: requiredTotalCostSchema,
  ...optionalCommonFields,
  chargingMode: z.enum(["AC", "DC"]).nullable().optional().default(null),
  startSoc: z
    .number()
    .int()
    .min(0)
    .max(100)
    .nullable()
    .optional()
    .default(null),
  endSoc: z.number().int().min(0).max(100).nullable().optional().default(null),
  durationMinutes: z
    .number()
    .int()
    .positive()
    .max(10_080)
    .nullable()
    .optional()
    .default(null),
  // M10: optional, so pre-M10 requests keep their meaning (paid, measured).
  costKind: z.enum(["ACTUAL", "ESTIMATED"]).optional().default("ACTUAL"),
  chargingSite: z
    .enum(["HOME", "PUBLIC", "WORKPLACE", "OTHER"])
    .nullable()
    .optional()
    .default(null),
  qtyEstimated: z.boolean().optional().default(false),
  batteryKwh: decimalString({
    label: "电池得到的电量",
    integerDigits: 7,
    scale: 3,
    allowZero: false,
  })
    .nullable()
    .optional()
    .default(null),
  estimate: z
    .object({
      tariffId: z.string().trim().min(1).max(30),
      mode: z.enum(["WINDOW", "BANDS"]),
      bandKwh: z
        .array(
          z
            .object({
              name: z.string().trim().min(1).max(20),
              kwh: decimalString({
                label: "时段电量",
                integerDigits: 7,
                scale: 3,
                allowZero: true,
              }),
            })
            .strict(),
        )
        .max(8)
        .optional()
        .default([]),
    })
    .strict()
    .nullable()
    .optional()
    .default(null),
};

function addSocValidation(
  value: {
    startSoc: number | null;
    endSoc: number | null;
    costKind?: "ACTUAL" | "ESTIMATED";
    durationMinutes?: number | null;
    estimate?: { mode: "WINDOW" | "BANDS"; bandKwh: unknown[] } | null;
  },
  context: z.RefinementCtx,
) {
  if (value.estimate && value.costKind !== "ESTIMATED") {
    context.addIssue({
      code: "custom",
      path: ["costKind"],
      message: "按电价估算的费用必须标为估算",
    });
  }
  if (value.estimate?.mode === "WINDOW" && !value.durationMinutes) {
    context.addIssue({
      code: "custom",
      path: ["durationMinutes"],
      message: "按时间估算需要填写充电时长",
    });
  }
  if (value.estimate?.mode === "BANDS" && value.estimate.bandKwh.length === 0) {
    context.addIssue({
      code: "custom",
      path: ["estimate"],
      message: "按时段估算需要填写各时段电量",
    });
  }
  if (
    value.startSoc !== null &&
    value.endSoc !== null &&
    value.endSoc < value.startSoc
  ) {
    context.addIssue({
      code: "custom",
      path: ["endSoc"],
      message: "结束电量不能低于起始电量",
    });
  }
}

const fuelCreateSchema = z.object(fuelCreateFields).strict();
const chargingCreateSchema = z
  .object(chargingFields)
  .strict()
  .superRefine(addSocValidation);

export const createEnergyRecordSchema = z.discriminatedUnion("type", [
  fuelCreateSchema,
  chargingCreateSchema,
]);

const correctionReason = z
  .string()
  .trim()
  .min(1, "请填写更正原因")
  .max(500, "更正原因不能超过 500 个字符");

const fuelCorrectionSchema = z
  .object({
    type: z.literal("FUEL"),
    occurredAt: requiredOccurredAtSchema,
    odometerKm: optionalFuelOdometerSchema,
    quantity: optionalFuelQuantitySchema,
    totalCost: requiredTotalCostSchema,
    ...fuelOptionalFields,
    correctionReason,
  })
  .strict();
const chargingCorrectionSchema = z
  .object({
    ...chargingFields,
    correctionReason,
  })
  .strict()
  .superRefine(addSocValidation);

export const correctEnergyRecordSchema = z.discriminatedUnion("type", [
  fuelCorrectionSchema,
  chargingCorrectionSchema,
]);

export const energyVehicleIdSchema = z.string().trim().min(1).max(30);
export const energyRecordIdSchema = z.string().trim().min(1).max(30);

export type CreateEnergyRecordInput = z.infer<typeof createEnergyRecordSchema>;
export type CorrectEnergyRecordInput = z.infer<
  typeof correctEnergyRecordSchema
>;
