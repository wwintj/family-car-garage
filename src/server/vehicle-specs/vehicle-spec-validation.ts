import "server-only";

import { z } from "zod";

import {
  CUSTOM_SPEC_KEY_PATTERN,
  VEHICLE_SPEC_CONFIRMATIONS,
  VEHICLE_SPEC_SCOPES,
  VEHICLE_SPEC_SOURCES,
  getVehicleSpecDefinition,
  validateSpecValue,
} from "@/lib/vehicle-spec-catalog";

/** Sent by the client to create a new custom parameter. */
export const NEW_CUSTOM_SPEC_KEY = "custom.new";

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

const specKeySchema = z
  .string()
  .trim()
  .min(1, "请选择参数")
  .max(40)
  .refine(
    (key) =>
      key === NEW_CUSTOM_SPEC_KEY ||
      CUSTOM_SPEC_KEY_PATTERN.test(key) ||
      getVehicleSpecDefinition(key) !== null,
    "参数不存在",
  );

const scopeSchema = z.enum(VEHICLE_SPEC_SCOPES);

export const setVehicleSpecSchema = z
  .object({
    action: z.literal("set"),
    scope: scopeSchema,
    key: specKeySchema,
    value: z
      .string()
      .trim()
      .min(1, "请填写参数值")
      .max(500, "参数值不能超过 500 个字符"),
    unit: optionalText("单位", 20),
    customLabel: optionalText("参数名称", 60),
    source: z.enum(VEHICLE_SPEC_SOURCES),
    sourceNote: optionalText("来源说明", 300),
    confirmation: z.enum(VEHICLE_SPEC_CONFIRMATIONS),
    reason: optionalText("修改原因", 500),
  })
  .strict()
  .superRefine((value, context) => {
    const isCustom = value.key.startsWith("custom.");

    if (isCustom && !value.customLabel) {
      context.addIssue({
        code: "custom",
        path: ["customLabel"],
        message: "请填写参数名称",
      });
    }

    if (!isCustom && value.customLabel) {
      context.addIssue({
        code: "custom",
        path: ["customLabel"],
        message: "目录参数不能自定义名称",
      });
    }

    const valueError = validateSpecValue(
      isCustom ? "custom.x" : value.key,
      value.value,
      value.unit,
    );

    if (valueError) {
      context.addIssue({
        code: "custom",
        path: ["value"],
        message: valueError,
      });
    }
  });

export const removeVehicleSpecSchema = z
  .object({
    action: z.literal("remove"),
    scope: scopeSchema,
    key: specKeySchema.refine(
      (key) => key !== NEW_CUSTOM_SPEC_KEY,
      "参数不存在",
    ),
    reason: z
      .string()
      .trim()
      .min(1, "请填写删除原因")
      .max(500, "删除原因不能超过 500 个字符"),
  })
  .strict();

export const vehicleSpecMutationSchema = z.discriminatedUnion("action", [
  setVehicleSpecSchema,
  removeVehicleSpecSchema,
]);

export type SetVehicleSpecInput = z.infer<typeof setVehicleSpecSchema>;
export type RemoveVehicleSpecInput = z.infer<typeof removeVehicleSpecSchema>;
export type VehicleSpecMutationInput = z.infer<
  typeof vehicleSpecMutationSchema
>;
