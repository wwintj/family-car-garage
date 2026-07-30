import "server-only";

import { z } from "zod";

const currentYear = new Date().getUTCFullYear();

function requiredText(label: string, maxLength: number) {
  return z
    .string()
    .trim()
    .min(1, `${label}不能为空`)
    .max(maxLength, `${label}不能超过 ${maxLength} 个字符`);
}

function optionalText(label: string, maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength, `${label}不能超过 ${maxLength} 个字符`)
    .transform((value) => value || null)
    .nullable();
}

const dateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "购买日期格式不正确")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, "购买日期格式不正确")
  .nullable();

const vehicleProfileFields = {
  name: requiredText("车辆名称", 80),
  brand: requiredText("品牌", 80),
  model: requiredText("型号", 100),
  modelYear: z
    .number()
    .int("年份必须是整数")
    .min(1886, "年份不正确")
    .max(currentYear + 1, "年份不正确")
    .nullable(),
  licensePlate: optionalText("车牌", 32),
  vin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN 必须是 17 位有效字符")
    .nullable(),
  color: optionalText("颜色", 50),
  purchaseDate: dateSchema,
  notes: optionalText("备注", 5_000),
};

export const vehiclePowertrainSchema = z.enum([
  "GASOLINE",
  "DIESEL",
  "BATTERY_ELECTRIC",
  "PLUG_IN_HYBRID",
  "HYBRID",
  "RANGE_EXTENDED",
]);

export const vehicleStatusSchema = z.enum(["ACTIVE", "ARCHIVED"]);

export const createVehicleSchema = z
  .object({
    ...vehicleProfileFields,
    powertrain: vehiclePowertrainSchema,
  })
  .strict();

export const updateVehicleProfileSchema = z
  .object({
    action: z.literal("update-profile"),
    ...vehicleProfileFields,
  })
  .strict();

export const setVehicleStatusSchema = z
  .object({
    action: z.literal("set-status"),
    status: vehicleStatusSchema,
  })
  .strict();

export const setVehicleAccessSchema = z
  .object({
    action: z.literal("set-access"),
    userIds: z
      .array(z.string().trim().min(1).max(30))
      .max(200, "授权用户数量过多"),
  })
  .strict()
  .superRefine((value, context) => {
    if (new Set(value.userIds).size !== value.userIds.length) {
      context.addIssue({
        code: "custom",
        path: ["userIds"],
        message: "授权用户不能重复",
      });
    }
  });

export const patchVehicleSchema = z.discriminatedUnion("action", [
  updateVehicleProfileSchema,
  setVehicleStatusSchema,
  setVehicleAccessSchema,
]);

export const vehicleIdSchema = z.string().trim().min(1).max(30);

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type PatchVehicleInput = z.infer<typeof patchVehicleSchema>;
