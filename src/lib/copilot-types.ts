/** M11 Copilot: question in, answer with server-built sources out. */

export const COPILOT_QUESTION_MAX = 2000;
export const COPILOT_MAX_TOOL_CALLS = 4;
export const COPILOT_MAX_VEHICLES = 20;

export const COPILOT_TOOL_LABELS = {
  search_documents: "检索资料",
  vehicle_profile: "车辆概况",
  maintenance_plan: "保养计划",
  recent_records: "最近记录",
  cost_summary: "费用汇总",
  warranty_status: "质保与套餐",
  part_stock: "零件库存",
} as const;

export type CopilotToolName = keyof typeof COPILOT_TOOL_LABELS;

export type CopilotSourceDto = {
  /** "S1" for documents, "R1" for records and pages of this system. */
  tag: string;
  kind: "DOCUMENT" | "RECORD";
  label: string;
  href: string;
  /** Trust level of a document (official / third party / own notes). */
  trust: string | null;
};

export type CopilotAnswerDto = {
  answer: string;
  insufficient: boolean;
  /** Sources the answer cites, in order of first use. */
  cited: CopilotSourceDto[];
  /** Everything the tools returned (cited or not). */
  consulted: CopilotSourceDto[];
  toolsUsed: Array<{ name: CopilotToolName; label: string; summary: string }>;
  rejectedCalls: Array<{ name: string; reason: string }>;
  removedCitations: number;
  modelLabel: string;
  usedFallback: boolean;
  redactedCount: number;
  cost: string | null;
  currency: string;
};

const TAG = /\[([SR]\d{1,3})\]/g;

/**
 * Keeps only citation tags that name a source this answer was actually given;
 * any other tag (made up by the model) is removed from the text.
 */
export function cleanCitations(
  answer: string,
  known: ReadonlySet<string>,
): { text: string; used: string[]; removed: number } {
  const used: string[] = [];
  let removed = 0;
  const text = answer.replace(TAG, (match, tag: string) => {
    if (!known.has(tag)) {
      removed += 1;
      return "";
    }
    if (!used.includes(tag)) used.push(tag);
    return match;
  });
  return { text: text.replace(/[ \t]{2,}/g, " ").trim(), used, removed };
}
