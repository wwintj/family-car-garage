import { z } from "zod";

import {
  DOCUMENT_CATEGORIES,
  MAX_AI_EXTRACTION_CHUNKS,
  MAX_PASTED_TEXT_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  RULE_DRAFT_ACTIONS,
  TRUST_LEVELS,
} from "@/lib/knowledge-types";

export const knowledgeIdSchema = z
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
    .transform((value) => value ?? null);
}

const requiredText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .min(1, `请填写${label}`)
    .max(max, `${label}不能超过 ${max} 字`)
    .refine((value) => !CONTROL_CHARS.test(value), `${label}包含无效字符`);

const optionalDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD")
  .refine(
    (value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)),
    "日期无效",
  )
  .nullable()
  .or(z.literal("").transform(() => null));

/** Official links are only displayed, never fetched by the server. */
const officialUrl = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return (
        (url.protocol === "https:" || url.protocol === "http:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "链接需以 http:// 或 https:// 开头，且不能包含账号密码")
  .transform((value) => value || null)
  .nullable()
  .transform((value) => value ?? null);

export const documentMetaSchema = z.object({
  title: requiredText(200, "标题"),
  category: z.enum(DOCUMENT_CATEGORIES),
  trustLevel: z.enum(TRUST_LEVELS),
  region: optionalText(60),
  applicability: optionalText(500),
  officialUrl,
  notes: optionalText(2000),
});
export type DocumentMetaInput = z.infer<typeof documentMetaSchema>;

/** A version's content is an uploaded attachment, or pasted text. */
export const documentVersionSchema = z
  .object({
    versionLabel: optionalText(100),
    publishedOn: optionalDate,
    retrievedOn: optionalDate,
    confirmedOn: optionalDate,
    attachmentId: knowledgeIdSchema.nullable(),
    text: z
      .string()
      .max(
        MAX_PASTED_TEXT_CHARS,
        `粘贴的文字不能超过 ${MAX_PASTED_TEXT_CHARS} 字`,
      )
      .nullable(),
  })
  .refine(
    (value) =>
      (value.attachmentId === null) !==
      (value.text === null || !value.text.trim()),
    { message: "请选择一个附件或粘贴文字（二选一）", path: ["attachmentId"] },
  );
export type DocumentVersionInput = z.infer<typeof documentVersionSchema>;

export const createDocumentSchema = z.object({
  meta: documentMetaSchema,
  version: documentVersionSchema,
});

export const updateDocumentSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update"), meta: documentMetaSchema }),
  z.object({ action: z.literal("archive") }),
  z.object({ action: z.literal("restore") }),
]);

const interval = (max: number) =>
  z
    .number()
    .int("请输入整数")
    .min(1, "必须大于 0")
    .max(max, "数值过大")
    .nullable();

export const ruleDraftFieldsSchema = z
  .object({
    itemName: requiredText(100, "保养项目"),
    action: z.enum(RULE_DRAFT_ACTIONS),
    firstIntervalKm: interval(1_000_000),
    firstIntervalMonths: interval(600),
    intervalKm: interval(1_000_000),
    intervalMonths: interval(600),
    condition: optionalText(500),
    notes: optionalText(1000),
  })
  .refine(
    (value) =>
      [
        value.firstIntervalKm,
        value.firstIntervalMonths,
        value.intervalKm,
        value.intervalMonths,
      ].some((item) => item !== null) || value.condition !== null,
    { message: "至少填写一个周期或条件说明", path: ["intervalKm"] },
  );
export type RuleDraftFields = z.infer<typeof ruleDraftFieldsSchema>;

export const createRuleDraftSchema = z.object({
  fields: ruleDraftFieldsSchema,
  documentVersionId: knowledgeIdSchema.nullable(),
  chunkIds: z.array(knowledgeIdSchema).max(10).default([]),
});

export const updateRuleDraftSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("edit"), fields: ruleDraftFieldsSchema }),
  z.object({
    action: z.literal("review"),
    decision: z.enum(["CONFIRMED", "REJECTED"]),
    note: optionalText(500),
  }),
]);

export const aiExtractionRequestSchema = z.object({
  chunkIds: z
    .array(knowledgeIdSchema)
    .min(1, "请至少选择一个段落")
    .max(
      MAX_AI_EXTRACTION_CHUNKS,
      `最多选择 ${MAX_AI_EXTRACTION_CHUNKS} 个段落`,
    ),
});

/** What the model must return. Anything else is dropped. */
export const aiExtractionResultSchema = z.object({
  items: z
    .array(
      z.object({
        itemName: z.string(),
        action: z.string(),
        firstIntervalKm: z.number().nullable().optional(),
        firstIntervalMonths: z.number().nullable().optional(),
        intervalKm: z.number().nullable().optional(),
        intervalMonths: z.number().nullable().optional(),
        condition: z.string().nullable().optional(),
        sourceChunk: z.number().int(),
        quote: z.string().nullable().optional(),
      }),
    )
    .max(50),
});

export const searchQuerySchema = z
  .string()
  .trim()
  .max(MAX_SEARCH_QUERY_CHARS)
  .transform((value) => value.replace(/\s+/g, " "));
