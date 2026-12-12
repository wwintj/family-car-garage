import { z } from "zod";

import { AI_DRAFT_KINDS, AI_DRAFT_TEXT_MAX } from "@/lib/ai-draft-types";
import { COPILOT_QUESTION_MAX } from "@/lib/copilot-types";

const shortId = z.string().trim().min(1).max(30);

export const copilotAskSchema = z
  .object({
    question: z
      .string({ error: "请输入问题" })
      .trim()
      .min(1, "请输入问题")
      .max(COPILOT_QUESTION_MAX, `问题不能超过 ${COPILOT_QUESTION_MAX} 个字符`),
    vehicleId: shortId.nullable().optional().default(null),
  })
  .strict();

const draftKind = z.enum(AI_DRAFT_KINDS, { error: "请选择草稿类型" });

export const createAiDraftSchema = z.discriminatedUnion("source", [
  z
    .object({
      vehicleId: shortId,
      source: z.literal("TEXT"),
      kind: draftKind,
      text: z
        .string({ error: "请输入内容" })
        .trim()
        .min(2, "请输入内容")
        .max(AI_DRAFT_TEXT_MAX, `内容不能超过 ${AI_DRAFT_TEXT_MAX} 个字符`),
    })
    .strict(),
  z
    .object({
      vehicleId: shortId,
      source: z.literal("IMAGE"),
      kind: draftKind,
      attachmentId: shortId,
      consent: z.boolean(),
      note: z
        .string()
        .trim()
        .max(500, "补充说明不能超过 500 个字符")
        .transform((value) => value || null)
        .nullable()
        .optional()
        .default(null),
    })
    .strict(),
]);

export const confirmAiDraftSchema = z
  .object({
    data: z.unknown(),
    retry: z.boolean().optional().default(false),
  })
  .strict();

export const aiDraftIdSchema = shortId;
