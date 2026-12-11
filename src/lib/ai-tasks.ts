/**
 * AI task catalog shared by the server and the settings UI. A task names what
 * the model is used for; each route maps one task to configured models.
 */
export const AI_TASKS = [
  "GENERAL_CHAT",
  "DOCUMENT_EXTRACTION",
  "VISION_OCR",
  "DRAFT_GENERATION",
] as const;

export type AiTaskName = (typeof AI_TASKS)[number];

export type AiCapability = "vision" | "json" | "tools";

export type AiModelCapabilities = {
  supportsVision: boolean;
  supportsJson: boolean;
  supportsTools: boolean;
};

export const AI_TASK_DEFINITIONS: Record<
  AiTaskName,
  {
    label: string;
    description: string;
    requires: readonly AiCapability[];
    /** Whether this milestone has a user-facing entry for the task. */
    available: boolean;
  }
> = {
  GENERAL_CHAT: {
    label: "问答",
    description: "AI 助手的单轮问答。",
    requires: [],
    available: true,
  },
  DOCUMENT_EXTRACTION: {
    label: "资料提取",
    description: "从手册等资料中提取结构化信息（后续里程碑启用）。",
    requires: ["json"],
    available: false,
  },
  VISION_OCR: {
    label: "图片识别",
    description: "识别工单、小票等图片（后续里程碑启用）。",
    requires: ["vision"],
    available: false,
  },
  DRAFT_GENERATION: {
    label: "草稿生成",
    description: "生成待确认的记录草稿（后续里程碑启用）。",
    requires: ["json"],
    available: false,
  },
};

export const AI_CAPABILITY_LABELS: Record<AiCapability, string> = {
  vision: "视觉",
  json: "JSON 输出",
  tools: "工具调用",
};

export function isAiTaskName(value: unknown): value is AiTaskName {
  return (
    typeof value === "string" && (AI_TASKS as readonly string[]).includes(value)
  );
}

export function missingCapabilities(
  task: AiTaskName,
  model: AiModelCapabilities,
): AiCapability[] {
  return AI_TASK_DEFINITIONS[task].requires.filter((capability) => {
    switch (capability) {
      case "vision":
        return !model.supportsVision;
      case "json":
        return !model.supportsJson;
      case "tools":
        return !model.supportsTools;
    }
  });
}

export const AI_UNAVAILABLE_MESSAGES = {
  DISABLED: "AI 功能未开启。超级管理员可在“AI 设置”中开启。",
  MASTER_KEY_MISSING: "服务器未配置 AI 主密钥，AI 功能不可用。",
  MEMBERS_NOT_ALLOWED: "AI 功能目前只对超级管理员开放。",
  NO_ROUTE: "还没有为这项任务配置可用的模型。",
} as const;

export type AiUnavailableReason = keyof typeof AI_UNAVAILABLE_MESSAGES;
