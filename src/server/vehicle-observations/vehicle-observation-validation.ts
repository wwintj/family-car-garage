import "server-only";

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

const observedAtSchema = z
  .string()
  .datetime({ offset: true, message: "记录时间格式不正确" })
  .transform((value) => new Date(value))
  .refine(
    (value) => value.getTime() <= Date.now() + 5 * 60 * 1_000,
    "记录时间不能晚于当前时间 5 分钟以上",
  );

const odometerSchema = z
  .string()
  .regex(/^\d{1,9}(?:\.\d)?$/, "里程格式不正确（最多 1 位小数）")
  .nullable()
  .optional()
  .default(null);

function percentSchema(label: string) {
  return z
    .number()
    .int(`${label}必须是整数`)
    .min(0, `${label}不能小于 0`)
    .max(100, `${label}不能大于 100`)
    .nullable()
    .optional()
    .default(null);
}

const readingFields = {
  observedAt: observedAtSchema,
  odometerKm: odometerSchema,
  fuelLevelPercent: percentSchema("油量"),
  socPercent: percentSchema("电量"),
  rangeKm: z
    .number()
    .int("续航必须是整数")
    .min(0, "续航不能小于 0")
    .max(5_000, "续航不能超过 5000 km")
    .nullable()
    .optional()
    .default(null),
  isOdometerReset: z.boolean().optional().default(false),
  rollbackConfirmed: z.boolean().optional().default(false),
  notes: optionalText("备注", 2_000),
};

type ReadingShape = {
  odometerKm: string | null;
  fuelLevelPercent: number | null;
  socPercent: number | null;
  rangeKm: number | null;
  isOdometerReset: boolean;
};

function refineReading(value: ReadingShape, context: z.RefinementCtx) {
  if (
    value.odometerKm === null &&
    value.fuelLevelPercent === null &&
    value.socPercent === null &&
    value.rangeKm === null
  ) {
    context.addIssue({
      code: "custom",
      path: ["odometerKm"],
      message: "请至少填写一项读数",
    });
  }

  if (value.isOdometerReset && value.odometerKm === null) {
    context.addIssue({
      code: "custom",
      path: ["odometerKm"],
      message: "仪表更换时请填写新仪表的里程",
    });
  }
}

export const createVehicleObservationSchema = z
  .object(readingFields)
  .strict()
  .superRefine(refineReading);

const reasonSchema = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `请填写${label}`)
    .max(500, `${label}不能超过 500 个字符`);

export const correctVehicleObservationSchema = z
  .object({
    action: z.literal("correct"),
    ...readingFields,
    correctionReason: reasonSchema("更正原因"),
  })
  .strict()
  .superRefine(refineReading);

export const voidVehicleObservationSchema = z
  .object({
    action: z.literal("void"),
    correctionReason: reasonSchema("作废原因"),
  })
  .strict();

export const patchVehicleObservationSchema = z.discriminatedUnion("action", [
  correctVehicleObservationSchema,
  voidVehicleObservationSchema,
]);

export const observationIdSchema = z.string().trim().min(1).max(30);

export type CreateVehicleObservationInput = z.infer<
  typeof createVehicleObservationSchema
>;
export type CorrectVehicleObservationInput = z.infer<
  typeof correctVehicleObservationSchema
>;
export type PatchVehicleObservationInput = z.infer<
  typeof patchVehicleObservationSchema
>;

/** M14: readings parsed from an OBD app's CSV log in the browser. */
export const OBD_IMPORT_LIMIT = 200;

const importedReadingSchema = z
  .object({
    observedAt: readingFields.observedAt,
    odometerKm: readingFields.odometerKm,
    fuelLevelPercent: readingFields.fuelLevelPercent,
    socPercent: readingFields.socPercent,
    rangeKm: readingFields.rangeKm,
  })
  .strict()
  .transform((value) => ({
    ...value,
    isOdometerReset: false,
    rollbackConfirmed: false,
    notes: null,
  }))
  .superRefine(refineReading);

export const importVehicleObservationsSchema = z
  .object({
    readings: z
      .array(importedReadingSchema)
      .min(1, "没有可导入的读数")
      .max(OBD_IMPORT_LIMIT, `一次最多导入 ${OBD_IMPORT_LIMIT} 条读数`),
  })
  .strict();

export type ImportedObservationInput = z.infer<typeof importedReadingSchema>;
