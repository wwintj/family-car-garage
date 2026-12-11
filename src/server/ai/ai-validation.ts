import { z } from "zod";

import { AI_TASKS } from "@/lib/ai-tasks";

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const trimmedText = (label: string, max: number) =>
  z
    .string({ error: `请填写${label}` })
    .trim()
    .min(1, `请填写${label}`)
    .max(max, `${label}不能超过 ${max} 个字符`)
    .refine((value) => !CONTROL_CHARACTERS.test(value), `${label}包含无效字符`);

const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, "币种应为 3 位字母代码，例如 CNY");

const optionalDecimal = (label: string, pattern: RegExp, hint: string) =>
  z
    .union([z.string(), z.null()])
    .transform((value) => (value === null ? null : value.trim()))
    .transform((value) => (value === "" ? null : value))
    .refine((value) => value === null || pattern.test(value), {
      message: `${label}格式不正确（${hint}）`,
    });

export const aiSettingsSchema = z.object({
  isEnabled: z.boolean(),
  allowMembers: z.boolean(),
  monthlyBudget: optionalDecimal(
    "月度预算",
    /^\d{1,10}(\.\d{1,2})?$/,
    "最多两位小数",
  ),
  budgetCurrency: currencySchema,
  perUserMonthlyRequestLimit: z
    .number()
    .int()
    .min(1, "每人每月请求数至少为 1")
    .max(100_000, "每人每月请求数过大")
    .nullable(),
  maxConcurrentPerUser: z
    .number()
    .int()
    .min(1, "并发数至少为 1")
    .max(10, "并发数不能超过 10"),
});

export type AiSettingsInput = z.infer<typeof aiSettingsSchema>;

const apiKeySchema = z
  .string()
  .trim()
  .min(1, "请填写 API Key")
  .max(500, "API Key 过长")
  .refine((value) => !/\s/.test(value), "API Key 不能包含空白字符");

const providerFields = {
  name: trimmedText("名称", 60),
  baseUrl: trimmedText("Base URL", 500),
  isLocalEndpoint: z.boolean(),
  timeoutMs: z
    .number()
    .int()
    .min(1_000, "超时至少 1 秒")
    .max(120_000, "超时不能超过 120 秒"),
  isEnabled: z.boolean(),
};

export const createAiProviderSchema = z.object({
  ...providerFields,
  apiKey: apiKeySchema.nullable(),
});

export const updateAiProviderSchema = z.discriminatedUnion("apiKeyAction", [
  z.object({ ...providerFields, apiKeyAction: z.literal("keep") }),
  z.object({ ...providerFields, apiKeyAction: z.literal("clear") }),
  z.object({
    ...providerFields,
    apiKeyAction: z.literal("replace"),
    apiKey: apiKeySchema,
  }),
]);

export type CreateAiProviderInput = z.infer<typeof createAiProviderSchema>;
export type UpdateAiProviderInput = z.infer<typeof updateAiProviderSchema>;

const priceSchema = (label: string) =>
  optionalDecimal(label, /^\d{1,8}(\.\d{1,4})?$/, "最多四位小数");

export const aiModelSchema = z.object({
  modelId: trimmedText("模型 ID", 200),
  displayName: trimmedText("显示名称", 100),
  supportsVision: z.boolean(),
  supportsJson: z.boolean(),
  supportsTools: z.boolean(),
  inputPricePerMillion: priceSchema("输入价格"),
  outputPricePerMillion: priceSchema("输出价格"),
  priceCurrency: currencySchema,
  maxOutputTokens: z
    .number()
    .int()
    .min(1, "最大输出至少为 1")
    .max(32_000, "最大输出不能超过 32000"),
  isEnabled: z.boolean(),
});

export type AiModelInput = z.infer<typeof aiModelSchema>;

export const aiIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(30)
  .regex(/^[a-z0-9]+$/);

export const aiTaskSchema = z.enum(AI_TASKS);

export const aiRouteSchema = z
  .object({
    primaryModelId: aiIdSchema,
    fallbackModelId: aiIdSchema.nullable(),
    allowCrossProviderFallback: z.boolean(),
  })
  .refine((value) => value.fallbackModelId !== value.primaryModelId, {
    message: "备用模型不能与主模型相同",
    path: ["fallbackModelId"],
  });

export type AiRouteInput = z.infer<typeof aiRouteSchema>;

export const AI_PROMPT_MAX_LENGTH = 4_000;

export const aiAskSchema = z.object({
  task: z.literal("GENERAL_CHAT"),
  prompt: z
    .string({ error: "请输入问题" })
    .trim()
    .min(1, "请输入问题")
    .max(AI_PROMPT_MAX_LENGTH, `问题不能超过 ${AI_PROMPT_MAX_LENGTH} 个字符`),
});

export type AiAskInput = z.infer<typeof aiAskSchema>;
