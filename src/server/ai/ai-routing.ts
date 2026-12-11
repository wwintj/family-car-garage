import { missingCapabilities, type AiTaskName } from "@/lib/ai-tasks";

export type RoutableModel = {
  id: string;
  modelId: string;
  displayName: string;
  isEnabled: boolean;
  supportsVision: boolean;
  supportsJson: boolean;
  supportsTools: boolean;
  provider: {
    id: string;
    name: string;
    isEnabled: boolean;
  };
};

export type RouteDefinition<M extends RoutableModel> = {
  primaryModel: M;
  fallbackModel: M | null;
  allowCrossProviderFallback: boolean;
};

export type ModelUsability =
  | "OK"
  | "MODEL_DISABLED"
  | "PROVIDER_DISABLED"
  | "MISSING_CAPABILITY"
  | "CROSS_PROVIDER_NOT_ALLOWED";

export const MODEL_USABILITY_LABELS: Record<ModelUsability, string> = {
  OK: "可用",
  MODEL_DISABLED: "模型已停用",
  PROVIDER_DISABLED: "服务商已停用",
  MISSING_CAPABILITY: "模型缺少该任务需要的能力",
  CROSS_PROVIDER_NOT_ALLOWED: "跨服务商回退未被允许",
};

export function checkModelUsability(
  task: AiTaskName,
  model: RoutableModel,
): ModelUsability {
  if (!model.provider.isEnabled) {
    return "PROVIDER_DISABLED";
  }

  if (!model.isEnabled) {
    return "MODEL_DISABLED";
  }

  if (missingCapabilities(task, model).length > 0) {
    return "MISSING_CAPABILITY";
  }

  return "OK";
}

export function checkFallbackUsability<M extends RoutableModel>(
  task: AiTaskName,
  route: RouteDefinition<M>,
): ModelUsability | null {
  if (!route.fallbackModel) {
    return null;
  }

  if (
    route.fallbackModel.provider.id !== route.primaryModel.provider.id &&
    !route.allowCrossProviderFallback
  ) {
    return "CROSS_PROVIDER_NOT_ALLOWED";
  }

  return checkModelUsability(task, route.fallbackModel);
}

export type RouteCandidate<M extends RoutableModel> = {
  model: M;
  isFallback: boolean;
};

/**
 * Models to try, in order. The fallback is only used when the primary is not
 * usable or fails with a retryable error, and only across providers when the
 * administrator explicitly allowed it (data then goes to another provider).
 */
export function resolveRouteCandidates<M extends RoutableModel>(
  task: AiTaskName,
  route: RouteDefinition<M>,
): RouteCandidate<M>[] {
  const candidates: RouteCandidate<M>[] = [];

  if (checkModelUsability(task, route.primaryModel) === "OK") {
    candidates.push({ model: route.primaryModel, isFallback: false });
  }

  if (route.fallbackModel && checkFallbackUsability(task, route) === "OK") {
    candidates.push({ model: route.fallbackModel, isFallback: true });
  }

  return candidates;
}
