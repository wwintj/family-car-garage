import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type {
  AiAssistantStateDto,
  AiKeyStatus,
  AiSettingsPageDto,
} from "@/lib/ai-types";
import { AI_TASK_DEFINITIONS, AI_TASKS, type AiTaskName } from "@/lib/ai-tasks";
import { getPrismaClient } from "@/server/db/prisma";

import { loadAiSetting } from "./ai-actor";
import { businessMonth } from "./ai-cost";
import { getMasterKeyStatus } from "./ai-crypto";
import { AiError } from "./ai-errors";
import { assertAiAvailableFor } from "./ai-gateway";
import {
  checkFallbackUsability,
  checkModelUsability,
  MODEL_USABILITY_LABELS,
} from "./ai-routing";
import { getEndpointAllowlist } from "./outbound-policy";

type ViewerState = {
  id: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
};

function decimalString(value: Prisma.Decimal | null): string | null {
  return value === null ? null : value.toString();
}

function keyStatus(
  keyId: string | null,
  currentKeyId: string | null,
): AiKeyStatus {
  if (keyId === null) {
    return "NONE";
  }

  return currentKeyId !== null && keyId !== currentKeyId ? "UNREADABLE" : "SET";
}

const modelSelect = {
  id: true,
  modelId: true,
  displayName: true,
  isEnabled: true,
  supportsVision: true,
  supportsJson: true,
  supportsTools: true,
  inputPricePerMillion: true,
  outputPricePerMillion: true,
  priceCurrency: true,
  maxOutputTokens: true,
  provider: { select: { id: true, name: true, isEnabled: true } },
} satisfies Prisma.AiModelSelect;

/** Super-admin settings page. Never includes key material. */
export async function getAiSettingsPage(
  now: Date = new Date(),
): Promise<AiSettingsPageDto> {
  const prisma = getPrismaClient();
  const periodMonth = businessMonth(now);
  const master = getMasterKeyStatus();
  const currentKeyId = master.status === "OK" ? master.keyId : null;

  const [
    setting,
    providers,
    routes,
    grouped,
    costs,
    unknownPriceCount,
    recent,
  ] = await Promise.all([
    loadAiSetting(prisma),
    prisma.aiProvider.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        baseUrl: true,
        isLocalEndpoint: true,
        timeoutMs: true,
        isEnabled: true,
        apiKeyKeyId: true,
        apiKeyLast4: true,
        models: {
          orderBy: { displayName: "asc" },
          select: modelSelect,
        },
      },
    }),
    prisma.aiTaskRoute.findMany({
      select: {
        task: true,
        allowCrossProviderFallback: true,
        primaryModel: { select: modelSelect },
        fallbackModel: { select: modelSelect },
      },
    }),
    prisma.aiUsage.groupBy({
      by: ["status"],
      where: { periodMonth },
      _count: { _all: true },
    }),
    prisma.aiUsage.groupBy({
      by: ["currency"],
      where: { periodMonth, status: "SUCCEEDED", cost: { not: null } },
      _sum: { cost: true },
    }),
    prisma.aiUsage.count({
      where: { periodMonth, status: "SUCCEEDED", costStatus: "UNKNOWN_PRICE" },
    }),
    prisma.aiUsage.findMany({
      orderBy: { startedAt: "desc" },
      take: 20,
      select: {
        id: true,
        task: true,
        providerName: true,
        modelId: true,
        isFallback: true,
        status: true,
        inputTokens: true,
        outputTokens: true,
        cost: true,
        costStatus: true,
        currency: true,
        errorCode: true,
        startedAt: true,
        user: { select: { displayName: true } },
      },
    }),
  ]);

  const countFor = (status: string) =>
    grouped.find((row) => row.status === status)?._count._all ?? 0;
  const budgetCost = costs.find(
    (row) => row.currency === setting.budgetCurrency,
  )?._sum.cost;

  return {
    masterKeyStatus: master.status,
    allowlist: [...getEndpointAllowlist()],
    setting: {
      isEnabled: setting.isEnabled,
      allowMembers: setting.allowMembers,
      monthlyBudget: decimalString(setting.monthlyBudget),
      budgetCurrency: setting.budgetCurrency,
      perUserMonthlyRequestLimit: setting.perUserMonthlyRequestLimit,
      maxConcurrentPerUser: setting.maxConcurrentPerUser,
    },
    providers: providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      baseUrl: provider.baseUrl,
      isLocalEndpoint: provider.isLocalEndpoint,
      timeoutMs: provider.timeoutMs,
      isEnabled: provider.isEnabled,
      apiKeyStatus: keyStatus(provider.apiKeyKeyId, currentKeyId),
      apiKeyMasked:
        provider.apiKeyLast4 === null ? null : `••••${provider.apiKeyLast4}`,
      models: provider.models.map((model) => ({
        id: model.id,
        modelId: model.modelId,
        displayName: model.displayName,
        supportsVision: model.supportsVision,
        supportsJson: model.supportsJson,
        supportsTools: model.supportsTools,
        inputPricePerMillion: decimalString(model.inputPricePerMillion),
        outputPricePerMillion: decimalString(model.outputPricePerMillion),
        priceCurrency: model.priceCurrency,
        maxOutputTokens: model.maxOutputTokens,
        isEnabled: model.isEnabled,
      })),
    })),
    routes: AI_TASKS.map((task) => {
      const definition = AI_TASK_DEFINITIONS[task];
      const route = routes.find((item) => item.task === task);
      const fallbackStatus = route ? checkFallbackUsability(task, route) : null;

      return {
        task,
        label: definition.label,
        description: definition.description,
        requires: [...definition.requires],
        available: definition.available,
        route: route
          ? {
              primaryModelId: route.primaryModel.id,
              fallbackModelId: route.fallbackModel?.id ?? null,
              allowCrossProviderFallback: route.allowCrossProviderFallback,
              primaryStatus:
                MODEL_USABILITY_LABELS[
                  checkModelUsability(task, route.primaryModel)
                ],
              fallbackStatus:
                fallbackStatus === null
                  ? null
                  : MODEL_USABILITY_LABELS[fallbackStatus],
            }
          : null,
      };
    }),
    usage: {
      periodMonth,
      succeeded: countFor("SUCCEEDED"),
      failed: countFor("FAILED"),
      inFlight: countFor("RESERVED"),
      costs: costs.map((row) => ({
        currency: row.currency,
        amount: (row._sum.cost ?? new Prisma.Decimal(0)).toFixed(4),
      })),
      unknownPriceCount,
      budgetUsed:
        setting.monthlyBudget === null
          ? null
          : (budgetCost ?? new Prisma.Decimal(0)).toFixed(4),
    },
    recentUsage: recent.map((row) => ({
      id: row.id,
      userName: row.user.displayName,
      task: row.task,
      providerName: row.providerName,
      modelId: row.modelId,
      isFallback: row.isFallback,
      status: row.status,
      inputTokens: row.inputTokens,
      outputTokens: row.outputTokens,
      cost: row.cost === null ? null : row.cost.toFixed(6),
      costStatus: row.costStatus,
      currency: row.currency,
      errorCode: row.errorCode,
      startedAt: row.startedAt.toISOString(),
    })),
  };
}

export async function getAiAssistantState(
  user: ViewerState,
  now: Date = new Date(),
  task: AiTaskName = "GENERAL_CHAT",
): Promise<AiAssistantStateDto> {
  const prisma = getPrismaClient();
  const [setting, route, monthRequests] = await Promise.all([
    loadAiSetting(prisma),
    prisma.aiTaskRoute.findUnique({
      where: { task },
      select: {
        allowCrossProviderFallback: true,
        primaryModel: { select: modelSelect },
        fallbackModel: { select: modelSelect },
      },
    }),
    prisma.aiUsage.count({
      where: {
        userId: user.id,
        periodMonth: businessMonth(now),
        status: { in: ["RESERVED", "SUCCEEDED"] },
      },
    }),
  ]);
  const base = {
    isAdmin: user.role === "SUPER_ADMIN",
    monthRequests,
    monthRequestLimit: setting.perUserMonthlyRequestLimit,
  };

  try {
    assertAiAvailableFor(user, setting);
  } catch (error) {
    if (error instanceof AiError) {
      const reason =
        error.code === "MASTER_KEY_MISSING"
          ? "MASTER_KEY_MISSING"
          : error.code === "MEMBERS_NOT_ALLOWED" || error.code === "FORBIDDEN"
            ? "MEMBERS_NOT_ALLOWED"
            : "DISABLED";

      return { ...base, available: false, reason };
    }

    throw error;
  }

  const usable =
    route !== null &&
    (checkModelUsability(task, route.primaryModel) === "OK" ||
      checkFallbackUsability(task, route) === "OK");

  return {
    ...base,
    available: usable,
    reason: usable ? null : "NO_ROUTE",
  };
}

/**
 * Whether to show the "AI 助手" navigation entry. Used by the dashboard
 * layout, so it must never break core pages: any failure means "hidden".
 */
export async function isAiAssistantVisible(
  user: ViewerState,
): Promise<boolean> {
  try {
    const setting = await loadAiSetting(getPrismaClient());
    assertAiAvailableFor(user, setting);
    return true;
  } catch {
    return false;
  }
}
