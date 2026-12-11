import type {
  AiCapability,
  AiTaskName,
  AiUnavailableReason,
} from "@/lib/ai-tasks";

export type AiKeyStatus = "NONE" | "SET" | "UNREADABLE";

export type AiModelDto = {
  id: string;
  modelId: string;
  displayName: string;
  supportsVision: boolean;
  supportsJson: boolean;
  supportsTools: boolean;
  inputPricePerMillion: string | null;
  outputPricePerMillion: string | null;
  priceCurrency: string;
  maxOutputTokens: number;
  isEnabled: boolean;
};

export type AiProviderDto = {
  id: string;
  name: string;
  baseUrl: string;
  isLocalEndpoint: boolean;
  timeoutMs: number;
  isEnabled: boolean;
  apiKeyStatus: AiKeyStatus;
  apiKeyMasked: string | null;
  models: AiModelDto[];
};

export type AiRouteDto = {
  task: AiTaskName;
  label: string;
  description: string;
  requires: AiCapability[];
  available: boolean;
  route: {
    primaryModelId: string;
    fallbackModelId: string | null;
    allowCrossProviderFallback: boolean;
    primaryStatus: string;
    fallbackStatus: string | null;
  } | null;
};

export type AiUsageRowDto = {
  id: string;
  userName: string;
  task: AiTaskName;
  providerName: string;
  modelId: string;
  isFallback: boolean;
  status: "RESERVED" | "SUCCEEDED" | "FAILED";
  inputTokens: number | null;
  outputTokens: number | null;
  cost: string | null;
  costStatus: "ESTIMATED" | "ESTIMATED_NO_USAGE" | "UNKNOWN_PRICE" | "NONE";
  currency: string;
  errorCode: string | null;
  startedAt: string;
};

export type AiSettingsPageDto = {
  masterKeyStatus: "OK" | "MISSING" | "INVALID";
  allowlist: string[];
  setting: {
    isEnabled: boolean;
    allowMembers: boolean;
    monthlyBudget: string | null;
    budgetCurrency: string;
    perUserMonthlyRequestLimit: number | null;
    maxConcurrentPerUser: number;
  };
  providers: AiProviderDto[];
  routes: AiRouteDto[];
  usage: {
    periodMonth: string;
    succeeded: number;
    failed: number;
    inFlight: number;
    costs: Array<{ currency: string; amount: string }>;
    unknownPriceCount: number;
    budgetUsed: string | null;
  };
  recentUsage: AiUsageRowDto[];
};

export type AiAssistantStateDto = {
  available: boolean;
  reason: AiUnavailableReason | null;
  isAdmin: boolean;
  monthRequests: number;
  monthRequestLimit: number | null;
};

export type AiAskResultDto = {
  text: string;
  providerName: string;
  modelLabel: string;
  usedFallback: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  cost: string | null;
  costStatus: "ESTIMATED" | "ESTIMATED_NO_USAGE" | "UNKNOWN_PRICE";
  currency: string;
  redactedCount: number;
};
