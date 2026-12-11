import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { AI_TASK_DEFINITIONS, type AiTaskName } from "@/lib/ai-tasks";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";

import {
  AI_SETTING_ID,
  lockAiSettingRow,
  lockAndRequireAiAdmin,
  type AiActorSnapshot,
  type AiMutationContext,
} from "./ai-actor";
import { encryptSecret, getMasterKeyStatus } from "./ai-crypto";
import { AiError } from "./ai-errors";
import { checkFallbackUsability, checkModelUsability } from "./ai-routing";
import type {
  AiModelInput,
  AiRouteInput,
  AiSettingsInput,
  CreateAiProviderInput,
  UpdateAiProviderInput,
} from "./ai-validation";
import {
  getEndpointAllowlist,
  OutboundError,
  validateEndpointUrl,
} from "./outbound-policy";

type TransactionClient = Prisma.TransactionClient;

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

function decimalOrNull(value: string | null): Prisma.Decimal | null {
  return value === null ? null : new Prisma.Decimal(value);
}

function sameDecimal(
  left: Prisma.Decimal | null,
  right: Prisma.Decimal | null,
): boolean {
  if (left === null || right === null) {
    return left === right;
  }

  return left.equals(right);
}

function assertSafeEndpoint(baseUrl: string, isLocalEndpoint: boolean) {
  try {
    validateEndpointUrl(baseUrl, {
      isLocalEndpoint,
      allowlist: getEndpointAllowlist(),
    });
  } catch (error) {
    if (error instanceof OutboundError) {
      throw new AiError("UNSAFE_URL", error.message);
    }

    throw error;
  }
}

function encryptApiKeyOrThrow(apiKey: string) {
  if (getMasterKeyStatus().status !== "OK") {
    throw new AiError("MASTER_KEY_MISSING");
  }

  const encrypted = encryptSecret(apiKey);

  return {
    apiKeyCiphertext: encrypted.ciphertext,
    apiKeyIv: encrypted.iv,
    apiKeyAuthTag: encrypted.authTag,
    apiKeyKeyId: encrypted.keyId,
    apiKeyLast4: encrypted.last4,
  };
}

const CLEARED_API_KEY = {
  apiKeyCiphertext: null,
  apiKeyIv: null,
  apiKeyAuthTag: null,
  apiKeyKeyId: null,
  apiKeyLast4: null,
};

async function audit(
  transaction: TransactionClient,
  context: AiMutationContext,
  action: AuditAction,
  targetType: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  await appendAuditLog(
    {
      actorUserId: context.userId,
      action,
      targetType,
      targetId,
      metadata,
      ipAddress: context.ipAddress,
    },
    transaction,
  );
}

export async function updateAiSettings(
  context: AiMutationContext,
  input: AiSettingsInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, context);
    await lockAiSettingRow(transaction);

    const current = await transaction.aiSetting.upsert({
      where: { id: AI_SETTING_ID },
      create: { id: AI_SETTING_ID },
      update: {},
    });
    const monthlyBudget = decimalOrNull(input.monthlyBudget);
    const changedFields = [
      current.isEnabled !== input.isEnabled && "isEnabled",
      current.allowMembers !== input.allowMembers && "allowMembers",
      !sameDecimal(current.monthlyBudget, monthlyBudget) && "monthlyBudget",
      current.budgetCurrency !== input.budgetCurrency && "budgetCurrency",
      current.perUserMonthlyRequestLimit !== input.perUserMonthlyRequestLimit &&
        "perUserMonthlyRequestLimit",
      current.maxConcurrentPerUser !== input.maxConcurrentPerUser &&
        "maxConcurrentPerUser",
    ].filter((field): field is string => typeof field === "string");

    if (changedFields.length === 0) {
      throw new AiError("NO_CHANGES");
    }

    await transaction.aiSetting.update({
      where: { id: AI_SETTING_ID },
      data: {
        isEnabled: input.isEnabled,
        allowMembers: input.allowMembers,
        monthlyBudget,
        budgetCurrency: input.budgetCurrency,
        perUserMonthlyRequestLimit: input.perUserMonthlyRequestLimit,
        maxConcurrentPerUser: input.maxConcurrentPerUser,
        updatedByUserId: context.userId,
      },
    });

    await audit(
      transaction,
      context,
      AuditAction.AI_SETTINGS_CHANGED,
      "AiSetting",
      AI_SETTING_ID,
      {
        changedFields,
        isEnabled: input.isEnabled,
        allowMembers: input.allowMembers,
      },
    );

    return { changedFields };
  });
}

export async function createAiProvider(
  context: AiMutationContext,
  input: CreateAiProviderInput,
) {
  assertSafeEndpoint(input.baseUrl, input.isLocalEndpoint);
  const encryptedKey = input.apiKey ? encryptApiKeyOrThrow(input.apiKey) : null;

  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      await lockAndRequireAiAdmin(transaction, context);

      const provider = await transaction.aiProvider.create({
        data: {
          name: input.name,
          baseUrl: input.baseUrl,
          isLocalEndpoint: input.isLocalEndpoint,
          timeoutMs: input.timeoutMs,
          isEnabled: input.isEnabled,
          ...(encryptedKey ?? CLEARED_API_KEY),
        },
        select: { id: true },
      });

      await audit(
        transaction,
        context,
        AuditAction.AI_PROVIDER_CHANGED,
        "AiProvider",
        provider.id,
        {
          change: "created",
          keyChange: encryptedKey ? "set" : "none",
          isLocalEndpoint: input.isLocalEndpoint,
          isEnabled: input.isEnabled,
        },
      );

      return provider;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AiError("NAME_TAKEN");
    }

    throw error;
  }
}

export async function updateAiProvider(
  context: AiMutationContext,
  providerId: string,
  input: UpdateAiProviderInput,
) {
  assertSafeEndpoint(input.baseUrl, input.isLocalEndpoint);
  const encryptedKey =
    input.apiKeyAction === "replace"
      ? encryptApiKeyOrThrow(input.apiKey)
      : null;

  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      await lockAndRequireAiAdmin(transaction, context);

      const current = await transaction.aiProvider.findUnique({
        where: { id: providerId },
        select: {
          name: true,
          baseUrl: true,
          isLocalEndpoint: true,
          timeoutMs: true,
          isEnabled: true,
          apiKeyCiphertext: true,
        },
      });

      if (!current) {
        throw new AiError("PROVIDER_NOT_FOUND");
      }

      const changedFields = [
        current.name !== input.name && "name",
        current.baseUrl !== input.baseUrl && "baseUrl",
        current.isLocalEndpoint !== input.isLocalEndpoint && "isLocalEndpoint",
        current.timeoutMs !== input.timeoutMs && "timeoutMs",
        current.isEnabled !== input.isEnabled && "isEnabled",
      ].filter((field): field is string => typeof field === "string");
      const keyChange =
        input.apiKeyAction === "replace"
          ? "replaced"
          : input.apiKeyAction === "clear" && current.apiKeyCiphertext
            ? "cleared"
            : "unchanged";

      if (changedFields.length === 0 && keyChange === "unchanged") {
        throw new AiError("NO_CHANGES");
      }

      await transaction.aiProvider.update({
        where: { id: providerId },
        data: {
          name: input.name,
          baseUrl: input.baseUrl,
          isLocalEndpoint: input.isLocalEndpoint,
          timeoutMs: input.timeoutMs,
          isEnabled: input.isEnabled,
          ...(keyChange === "replaced" ? encryptedKey : {}),
          ...(keyChange === "cleared" ? CLEARED_API_KEY : {}),
        },
      });

      await audit(
        transaction,
        context,
        AuditAction.AI_PROVIDER_CHANGED,
        "AiProvider",
        providerId,
        { change: "updated", changedFields, keyChange },
      );

      return { changedFields, keyChange };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AiError("NAME_TAKEN");
    }

    throw error;
  }
}

export async function deleteAiProvider(
  context: AiMutationContext,
  providerId: string,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, context);

    const provider = await transaction.aiProvider.findUnique({
      where: { id: providerId },
      select: { id: true, _count: { select: { models: true } } },
    });

    if (!provider) {
      throw new AiError("PROVIDER_NOT_FOUND");
    }

    if (provider._count.models > 0) {
      throw new AiError("IN_USE", "请先删除该服务商下的模型");
    }

    await transaction.aiProvider.delete({ where: { id: providerId } });
    await audit(
      transaction,
      context,
      AuditAction.AI_PROVIDER_CHANGED,
      "AiProvider",
      providerId,
      { change: "deleted" },
    );
  });
}

function modelData(input: AiModelInput) {
  return {
    modelId: input.modelId,
    displayName: input.displayName,
    supportsVision: input.supportsVision,
    supportsJson: input.supportsJson,
    supportsTools: input.supportsTools,
    inputPricePerMillion: decimalOrNull(input.inputPricePerMillion),
    outputPricePerMillion: decimalOrNull(input.outputPricePerMillion),
    priceCurrency: input.priceCurrency,
    maxOutputTokens: input.maxOutputTokens,
    isEnabled: input.isEnabled,
  };
}

export async function createAiModel(
  context: AiMutationContext,
  providerId: string,
  input: AiModelInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      await lockAndRequireAiAdmin(transaction, context);

      const provider = await transaction.aiProvider.findUnique({
        where: { id: providerId },
        select: { id: true },
      });

      if (!provider) {
        throw new AiError("PROVIDER_NOT_FOUND");
      }

      const model = await transaction.aiModel.create({
        data: { providerId, ...modelData(input) },
        select: { id: true },
      });

      await audit(
        transaction,
        context,
        AuditAction.AI_MODEL_CHANGED,
        "AiModel",
        model.id,
        { change: "created", providerId },
      );

      return model;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AiError("MODEL_TAKEN");
    }

    throw error;
  }
}

export async function updateAiModel(
  context: AiMutationContext,
  modelId: string,
  input: AiModelInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      await lockAndRequireAiAdmin(transaction, context);

      const current = await transaction.aiModel.findUnique({
        where: { id: modelId },
      });

      if (!current) {
        throw new AiError("MODEL_NOT_FOUND");
      }

      const next = modelData(input);
      const changedFields = (
        Object.keys(next) as Array<keyof typeof next>
      ).filter((field) => {
        const before = current[field];
        const after = next[field];

        if (
          before instanceof Prisma.Decimal ||
          after instanceof Prisma.Decimal
        ) {
          return !sameDecimal(
            before as Prisma.Decimal | null,
            after as Prisma.Decimal | null,
          );
        }

        return before !== after;
      });

      if (changedFields.length === 0) {
        throw new AiError("NO_CHANGES");
      }

      await transaction.aiModel.update({ where: { id: modelId }, data: next });
      await audit(
        transaction,
        context,
        AuditAction.AI_MODEL_CHANGED,
        "AiModel",
        modelId,
        { change: "updated", changedFields },
      );

      return { changedFields };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new AiError("MODEL_TAKEN");
    }

    throw error;
  }
}

export async function deleteAiModel(
  context: AiMutationContext,
  modelId: string,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, context);

    const model = await transaction.aiModel.findUnique({
      where: { id: modelId },
      select: {
        id: true,
        _count: { select: { primaryRoutes: true, fallbackRoutes: true } },
      },
    });

    if (!model) {
      throw new AiError("MODEL_NOT_FOUND");
    }

    if (model._count.primaryRoutes + model._count.fallbackRoutes > 0) {
      throw new AiError("IN_USE", "该模型正被任务路由使用，请先修改路由");
    }

    await transaction.aiModel.delete({ where: { id: modelId } });
    await audit(
      transaction,
      context,
      AuditAction.AI_MODEL_CHANGED,
      "AiModel",
      modelId,
      { change: "deleted" },
    );
  });
}

const routeModelSelect = {
  id: true,
  modelId: true,
  displayName: true,
  isEnabled: true,
  supportsVision: true,
  supportsJson: true,
  supportsTools: true,
  provider: { select: { id: true, name: true, isEnabled: true } },
} satisfies Prisma.AiModelSelect;

export async function setAiRoute(
  context: AiMutationContext,
  task: AiTaskName,
  input: AiRouteInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, context);

    const [primaryModel, fallbackModel] = await Promise.all([
      transaction.aiModel.findUnique({
        where: { id: input.primaryModelId },
        select: routeModelSelect,
      }),
      input.fallbackModelId
        ? transaction.aiModel.findUnique({
            where: { id: input.fallbackModelId },
            select: routeModelSelect,
          })
        : Promise.resolve(null),
    ]);

    if (!primaryModel || (input.fallbackModelId && !fallbackModel)) {
      throw new AiError("MODEL_NOT_FOUND");
    }

    const requirements = AI_TASK_DEFINITIONS[task].requires;

    if (checkModelUsability(task, primaryModel) === "MISSING_CAPABILITY") {
      throw new AiError(
        "INVALID_ROUTE",
        `主模型缺少该任务需要的能力（${requirements.join("、")}）`,
      );
    }

    const fallbackState = checkFallbackUsability(task, {
      primaryModel,
      fallbackModel,
      allowCrossProviderFallback: input.allowCrossProviderFallback,
    });

    if (fallbackState === "CROSS_PROVIDER_NOT_ALLOWED") {
      throw new AiError(
        "INVALID_ROUTE",
        "备用模型属于另一个服务商；如需跨服务商回退，请勾选允许",
      );
    }

    if (fallbackState === "MISSING_CAPABILITY") {
      throw new AiError("INVALID_ROUTE", "备用模型缺少该任务需要的能力");
    }

    const route = await transaction.aiTaskRoute.upsert({
      where: { task },
      create: {
        task,
        primaryModelId: input.primaryModelId,
        fallbackModelId: input.fallbackModelId,
        allowCrossProviderFallback: input.allowCrossProviderFallback,
      },
      update: {
        primaryModelId: input.primaryModelId,
        fallbackModelId: input.fallbackModelId,
        allowCrossProviderFallback: input.allowCrossProviderFallback,
      },
      select: { id: true },
    });

    await audit(
      transaction,
      context,
      AuditAction.AI_ROUTE_CHANGED,
      "AiTaskRoute",
      route.id,
      {
        change: "set",
        task,
        primaryModelId: input.primaryModelId,
        fallbackModelId: input.fallbackModelId,
        allowCrossProviderFallback: input.allowCrossProviderFallback,
      },
    );

    return route;
  });
}

export async function clearAiRoute(
  context: AiMutationContext,
  task: AiTaskName,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, context);

    const route = await transaction.aiTaskRoute.findUnique({
      where: { task },
      select: { id: true },
    });

    if (!route) {
      throw new AiError("NO_CHANGES");
    }

    await transaction.aiTaskRoute.delete({ where: { task } });
    await audit(
      transaction,
      context,
      AuditAction.AI_ROUTE_CHANGED,
      "AiTaskRoute",
      route.id,
      { change: "cleared", task },
    );
  });
}

export type { AiActorSnapshot };
