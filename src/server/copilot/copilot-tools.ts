import "server-only";

import { z } from "zod";

import { businessToday } from "@/lib/business-date";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  COPILOT_MAX_TOOL_CALLS,
  COPILOT_TOOL_LABELS,
  type CopilotSourceDto,
  type CopilotToolName,
} from "@/lib/copilot-types";
import { TRUST_LEVEL_LABELS } from "@/lib/knowledge-types";
import { PLAN_STATUS_LABELS } from "@/lib/maintenance-types";
import { TERM_STATE_LABELS } from "@/lib/warranty-types";
import { getCostPageForUser } from "@/server/costs/cost-queries";
import { getPrismaClient } from "@/server/db/prisma";
import { listParts } from "@/server/inventory/inventory-queries";
import { KnowledgeError } from "@/server/knowledge/knowledge-errors";
import { searchKnowledge } from "@/server/knowledge/knowledge-search";
import {
  loadOdometer,
  loadVehiclePlans,
} from "@/server/maintenance/maintenance-plans";
import { getWarrantyPageForUser } from "@/server/warranty/warranty-queries";

export type CopilotViewer = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

/** A vehicle the viewer may see, known to the model only by its alias. */
export type CopilotVehicle = {
  alias: string;
  id: string;
  name: string;
  brand: string;
  model: string;
  modelYear: number | null;
  powertrain: string;
  status: string;
};

const DOC_TEXT_CHARS = 1200;
const MAX_SOURCES = 40;

/** Hands out S/R tags for everything a tool shows the model. */
export class SourceRegistry {
  readonly sources: CopilotSourceDto[] = [];
  private documentCount = 0;
  private recordCount = 0;

  add(
    kind: CopilotSourceDto["kind"],
    label: string,
    href: string,
    trust: string | null = null,
  ): string | null {
    const existing = this.sources.find((source) => source.href === href);
    if (existing) return existing.tag;
    if (this.sources.length >= MAX_SOURCES) return null;
    const tag =
      kind === "DOCUMENT"
        ? `S${++this.documentCount}`
        : `R${++this.recordCount}`;
    this.sources.push({ tag, kind, label, href, trust });
    return tag;
  }

  tags(): Set<string> {
    return new Set(this.sources.map((source) => source.tag));
  }
}

export type ToolContext = {
  viewer: CopilotViewer;
  vehicles: readonly CopilotVehicle[];
  registry: SourceRegistry;
  now: Date;
};

const alias = z
  .string()
  .trim()
  .regex(/^V\d{1,2}$/, "车辆代号格式不对");
const year = z.string().regex(/^\d{4}$/);
const month = z.string().regex(/^(0?[1-9]|1[0-2])$/);

/** The whitelist. Arguments must match exactly: extra keys are rejected. */
export const toolCallSchema = z.discriminatedUnion("name", [
  z
    .object({
      name: z.literal("search_documents"),
      args: z
        .object({
          vehicle: alias.optional(),
          query: z.string().trim().min(2).max(100),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("vehicle_profile"),
      args: z.object({ vehicle: alias }).strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("maintenance_plan"),
      args: z.object({ vehicle: alias }).strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("recent_records"),
      args: z
        .object({
          vehicle: alias,
          kind: z.enum(["energy", "service"]),
          limit: z.number().int().min(1).max(10).optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("cost_summary"),
      args: z
        .object({
          vehicle: alias.optional(),
          year,
          month: month.optional(),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("warranty_status"),
      args: z.object({ vehicle: alias }).strict(),
    })
    .strict(),
  z
    .object({
      name: z.literal("part_stock"),
      args: z.object({ query: z.string().trim().min(1).max(60) }).strict(),
    })
    .strict(),
]);

export type ToolCall = z.infer<typeof toolCallSchema>;

export type RejectedCall = { name: string; reason: string };

function displayName(value: unknown): string {
  return typeof value === "string"
    ? Array.from(value).slice(0, 40).join("")
    : "（无名称）";
}

/**
 * Checks what the planner asked for. Only whitelisted, well-formed calls on
 * vehicles from this request's list survive; everything else is reported.
 */
export function validateToolCalls(
  planned: unknown,
  vehicles: readonly CopilotVehicle[],
): { calls: ToolCall[]; rejected: RejectedCall[] } {
  const list = Array.isArray(planned) ? planned : [];
  const calls: ToolCall[] = [];
  const rejected: RejectedCall[] = [];
  const seen = new Set<string>();
  const aliases = new Set(vehicles.map((vehicle) => vehicle.alias));

  for (const [index, entry] of list.entries()) {
    const name =
      entry && typeof entry === "object" && "name" in entry
        ? displayName((entry as { name: unknown }).name)
        : "（无名称）";

    if (index >= COPILOT_MAX_TOOL_CALLS) {
      rejected.push({
        name,
        reason: `超过每次最多 ${COPILOT_MAX_TOOL_CALLS} 个调用`,
      });
      continue;
    }
    if (!(name in COPILOT_TOOL_LABELS)) {
      rejected.push({ name, reason: "不在允许的只读工具列表中" });
      continue;
    }
    const parsed = toolCallSchema.safeParse(entry);
    if (!parsed.success) {
      rejected.push({ name, reason: "参数不符合要求" });
      continue;
    }
    const vehicle =
      "vehicle" in parsed.data.args ? parsed.data.args.vehicle : undefined;
    if (vehicle !== undefined && !aliases.has(vehicle)) {
      rejected.push({ name, reason: "车辆不在你可以查看的范围内" });
      continue;
    }
    const key = JSON.stringify(parsed.data);
    if (seen.has(key)) continue;
    seen.add(key);
    calls.push(parsed.data);
  }

  return { calls, rejected };
}

function vehicleOf(context: ToolContext, alias?: string) {
  return alias
    ? (context.vehicles.find((vehicle) => vehicle.alias === alias) ?? null)
    : null;
}

function tagged(tag: string | null, line: string): string {
  return tag ? `${line} [${tag}]` : line;
}

async function searchDocuments(
  context: ToolContext,
  args: { vehicle?: string; query: string },
): Promise<string> {
  const vehicle = vehicleOf(context, args.vehicle);
  let hits;
  try {
    hits = await searchKnowledge(context.viewer, args.query, {
      vehicleId:
        vehicle?.id ??
        (context.vehicles.length === 1 ? context.vehicles[0]!.id : undefined),
    });
  } catch (error) {
    if (error instanceof KnowledgeError) return "没有可检索的关键词。";
    throw error;
  }
  // searchKnowledge already filters by the viewer; keep only listed vehicles.
  const allowed = new Set(context.vehicles.map((entry) => entry.id));
  const top = hits.filter((hit) => allowed.has(hit.vehicleId)).slice(0, 5);
  if (top.length === 0) return `资料中没有找到“${args.query}”。`;

  const chunks = await getPrismaClient().documentChunk.findMany({
    where: { id: { in: top.map((hit) => hit.chunkId) } },
    select: { id: true, text: true },
  });
  const texts = new Map(chunks.map((chunk) => [chunk.id, chunk.text]));

  return top
    .map((hit) => {
      const label = `${hit.documentTitle}（第 ${hit.versionNumber} 版${
        hit.pageNumber ? `，第 ${hit.pageNumber} 页` : ""
      }）`;
      const tag = context.registry.add(
        "DOCUMENT",
        label,
        `/dashboard/vehicles/${encodeURIComponent(hit.vehicleId)}/documents/${encodeURIComponent(hit.documentId)}?chunk=${encodeURIComponent(hit.chunkId)}#chunk-${encodeURIComponent(hit.chunkId)}`,
        TRUST_LEVEL_LABELS[hit.trustLevel],
      );
      const text = Array.from(
        (texts.get(hit.chunkId) ?? hit.snippet).replace(/\s+/g, " "),
      )
        .slice(0, DOC_TEXT_CHARS)
        .join("");
      return `来源 [${tag}]：${label}，${TRUST_LEVEL_LABELS[hit.trustLevel]}，车辆 ${
        context.vehicles.find((entry) => entry.id === hit.vehicleId)?.alias ??
        "?"
      }\n${text}`;
    })
    .join("\n\n");
}

async function vehicleProfile(
  context: ToolContext,
  vehicle: CopilotVehicle,
): Promise<string> {
  const odometer = await loadOdometer(getPrismaClient(), vehicle.id);
  const tag = context.registry.add(
    "RECORD",
    `车辆概况：${vehicle.name}`,
    `/dashboard/vehicles/${vehicle.id}`,
  );
  return tagged(
    tag,
    `${vehicle.alias} ${vehicle.name}：${vehicle.brand} ${vehicle.model}${
      vehicle.modelYear ? `（${vehicle.modelYear} 款）` : ""
    }，动力 ${vehicle.powertrain}，状态 ${vehicle.status}，当前里程 ${
      odometer.current
        ? `${odometer.current.km} km（${formatBusinessDateTime(odometer.current.observedAt)} 记录）`
        : "未知"
    }${odometer.input.hasConflict ? "（里程有冲突读数）" : ""}`,
  );
}

async function maintenancePlan(
  context: ToolContext,
  vehicle: CopilotVehicle,
): Promise<string> {
  const { plans } = await loadVehiclePlans(
    getPrismaClient(),
    vehicle.id,
    businessToday(context.now),
  );
  const tag = context.registry.add(
    "RECORD",
    `保养计划：${vehicle.name}`,
    `/dashboard/vehicles/${vehicle.id}/maintenance`,
  );
  const active = plans.filter((plan) => plan.isActive).slice(0, 30);
  if (active.length === 0)
    return tagged(tag, `${vehicle.alias} 没有保养规则。`);
  return active
    .map((plan) =>
      tagged(
        tag,
        `${vehicle.alias} ${plan.itemName}：${PLAN_STATUS_LABELS[plan.plan.status]}；下次日期 ${
          plan.plan.dueDate ?? "未知"
        }${plan.plan.dueDateEstimated ? "（估计）" : ""}；下次里程 ${
          plan.plan.dueKm ? `${plan.plan.dueKm} km` : "未知"
        }${plan.hasConflict ? "；与其他规则冲突" : ""}`,
      ),
    )
    .join("\n");
}

async function recentRecords(
  context: ToolContext,
  vehicle: CopilotVehicle,
  kind: "energy" | "service",
  limit: number,
): Promise<string> {
  const prisma = getPrismaClient();
  if (kind === "energy") {
    const records = await prisma.energyRecord.findMany({
      where: { vehicleId: vehicle.id },
      select: {
        id: true,
        type: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            occurredAt: true,
            odometerKm: true,
            quantity: true,
            totalCost: true,
            costKind: true,
            stationName: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    const rows = records
      .flatMap((record) =>
        record.versions[0] ? [{ ...record, v: record.versions[0] }] : [],
      )
      .sort((a, b) => b.v.occurredAt.getTime() - a.v.occurredAt.getTime())
      .slice(0, limit);
    if (rows.length === 0) return `${vehicle.alias} 没有加油充电记录。`;
    return rows
      .map((row) => {
        const what = row.type === "FUEL" ? "加油" : "充电";
        const tag = context.registry.add(
          "RECORD",
          `${what}记录 ${formatBusinessDateTime(row.v.occurredAt)}`,
          `/dashboard/vehicles/${vehicle.id}/energy/${row.id}`,
        );
        return tagged(
          tag,
          `${vehicle.alias} ${what} ${formatBusinessDateTime(row.v.occurredAt)}：数量 ${
            row.v.quantity?.toString() ?? "未知"
          }，金额 ${row.v.totalCost.toString()} 元${
            row.v.costKind === "ESTIMATED" ? "（估算）" : ""
          }，里程 ${row.v.odometerKm?.toString() ?? "未知"}${
            row.v.stationName ? `，${row.v.stationName}` : ""
          }`,
        );
      })
      .join("\n");
  }

  const records = await prisma.serviceRecord.findMany({
    where: { vehicleId: vehicle.id },
    select: {
      id: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: {
          type: true,
          occurredAt: true,
          odometerKm: true,
          title: true,
          totalCost: true,
          providerName: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const rows = records
    .flatMap((record) =>
      record.versions[0] ? [{ ...record, v: record.versions[0] }] : [],
    )
    .sort((a, b) => b.v.occurredAt.getTime() - a.v.occurredAt.getTime())
    .slice(0, limit);
  if (rows.length === 0) return `${vehicle.alias} 没有维修保养记录。`;
  return rows
    .map((row) => {
      const tag = context.registry.add(
        "RECORD",
        `维修记录：${row.v.title}`,
        `/dashboard/vehicles/${vehicle.id}/service/${row.id}`,
      );
      return tagged(
        tag,
        `${vehicle.alias} ${row.v.type === "MAINTENANCE" ? "保养" : "维修"} ${formatBusinessDateTime(
          row.v.occurredAt,
        )}：${row.v.title}，实付 ${row.v.totalCost.toString()} 元，里程 ${
          row.v.odometerKm?.toString() ?? "未知"
        }${row.v.providerName ? `，${row.v.providerName}` : ""}`,
      );
    })
    .join("\n");
}

async function costSummary(
  context: ToolContext,
  args: { vehicle?: string; year: string; month?: string },
): Promise<string> {
  const vehicle = vehicleOf(context, args.vehicle);
  const month = args.month ? args.month.padStart(2, "0") : null;
  const query = {
    year: args.year,
    month,
    vehicleId:
      vehicle?.id ??
      (context.vehicles.length === 1 ? context.vehicles[0]!.id : null),
  };
  const [cash, consumption] = await Promise.all([
    getCostPageForUser(context.viewer, { ...query, basis: "CASH" }),
    getCostPageForUser(context.viewer, { ...query, basis: "CONSUMPTION" }),
  ]);
  const params = new URLSearchParams({ basis: "CASH", year: args.year });
  if (month) params.set("month", month);
  if (query.vehicleId) params.set("vehicleId", query.vehicleId);
  const tag = context.registry.add(
    "RECORD",
    `费用中心：${cash.periodLabel}`,
    `/dashboard/costs?${params.toString()}`,
  );
  const line = (label: string, page: typeof cash) =>
    `${label}：实际 ${page.report.totals.actual} 元，估算 ${page.report.totals.estimated} 元，金额未知 ${page.report.totals.unknownCount} 条`;
  return tagged(
    tag,
    `${cash.periodLabel}，${vehicle ? vehicle.alias : "全部可见车辆（含家庭公共）"}。${line(
      "现金口径（按付款日）",
      cash,
    )}；${line("消耗口径（按使用 / 平摊）", consumption)}${
      cash.truncated ? "；数据量过大，合计可能偏小" : ""
    }`,
  );
}

async function warrantyStatus(
  context: ToolContext,
  vehicle: CopilotVehicle,
): Promise<string> {
  const page = await getWarrantyPageForUser(
    context.viewer,
    vehicle.id,
    context.now,
  );
  if (!page) return `${vehicle.alias} 不可见。`;
  const tag = context.registry.add(
    "RECORD",
    `质保与套餐：${vehicle.name}`,
    `/dashboard/vehicles/${vehicle.id}/warranty`,
  );
  const lines = [
    ...page.policies
      .filter((policy) => !policy.isVoided)
      .map(
        (policy) =>
          `质保“${policy.title}”：${TERM_STATE_LABELS[policy.status.state]}，截止 ${
            policy.endsOn ?? "无"
          } / ${policy.endOdometerKm ? `${policy.endOdometerKm} km` : "无里程限制"}${
            policy.status.daysLeft !== null
              ? `，剩 ${policy.status.daysLeft} 天`
              : ""
          }${policy.status.kmLeft !== null ? `，剩 ${policy.status.kmLeft} km` : ""}`,
      ),
    ...page.packages
      .filter((entry) => !entry.isVoided)
      .map(
        (entry) =>
          `套餐“${entry.name}”：${TERM_STATE_LABELS[entry.status.state]}，有效期至 ${
            entry.validUntil ?? "无"
          }；剩余 ${entry.items.map((item) => `${item.name} ${item.remaining}/${item.quantity} 次`).join("、") || "无权益"}`,
      ),
  ];
  if (lines.length === 0)
    return tagged(tag, `${vehicle.alias} 没有登记质保或套餐。`);
  return lines
    .map((line) => tagged(tag, `${vehicle.alias} ${line}`))
    .join("\n");
}

async function partStock(
  context: ToolContext,
  args: { query: string },
): Promise<string> {
  const parts = (
    await listParts({
      query: args.query,
      includeArchived: false,
      lowOnly: false,
    })
  ).slice(0, 10);
  if (parts.length === 0) return `零件目录里没有“${args.query}”。`;
  return parts
    .map((part) => {
      const tag = context.registry.add(
        "RECORD",
        `零件：${part.name}`,
        `/dashboard/parts/${part.id}`,
      );
      return tagged(
        tag,
        `零件 ${part.name}${part.oemNumber ? `（OEM ${part.oemNumber}）` : ""}：库存 ${
          part.onHand
        } ${part.stockUnit}${part.isLow ? "，低于提醒数量" : ""}`,
      );
    })
    .join("\n");
}

/** Runs one validated call with the viewer's own permissions. */
export async function runToolCall(
  context: ToolContext,
  call: ToolCall,
): Promise<{ name: CopilotToolName; text: string }> {
  switch (call.name) {
    case "search_documents":
      return {
        name: call.name,
        text: await searchDocuments(context, call.args),
      };
    case "cost_summary":
      return { name: call.name, text: await costSummary(context, call.args) };
    case "part_stock":
      return { name: call.name, text: await partStock(context, call.args) };
    default: {
      const vehicle = vehicleOf(context, call.args.vehicle);
      if (!vehicle) {
        // validateToolCalls already checked; this is defence in depth.
        return { name: call.name, text: "车辆不在可查看范围内。" };
      }
      switch (call.name) {
        case "vehicle_profile":
          return {
            name: call.name,
            text: await vehicleProfile(context, vehicle),
          };
        case "maintenance_plan":
          return {
            name: call.name,
            text: await maintenancePlan(context, vehicle),
          };
        case "recent_records":
          return {
            name: call.name,
            text: await recentRecords(
              context,
              vehicle,
              call.args.kind,
              call.args.limit ?? 5,
            ),
          };
        case "warranty_status":
          return {
            name: call.name,
            text: await warrantyStatus(context, vehicle),
          };
      }
    }
  }
}

export const TOOL_CATALOG = [
  "search_documents {vehicle?: 车辆代号, query: 关键词}：检索已上传的手册和资料，返回原文片段和页码。",
  "vehicle_profile {vehicle}：品牌、型号、年款、动力、当前里程。",
  "maintenance_plan {vehicle}：保养项目、状态、下次日期和里程。",
  'recent_records {vehicle, kind: "energy" 或 "service", limit?: 1-10}：最近的加油充电或维修保养记录。',
  "cost_summary {vehicle?, year: YYYY, month?: 1-12}：现金口径和消耗口径的费用合计。",
  "warranty_status {vehicle}：质保与保养套餐状态、剩余天数和次数。",
  "part_stock {query}：零件目录中的库存数量。",
].join("\n");
