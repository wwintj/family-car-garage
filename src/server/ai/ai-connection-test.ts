import "server-only";

import { getPrismaClient } from "@/server/db/prisma";

import { lockAndRequireAiAdmin, type AiActorSnapshot } from "./ai-actor";
import {
  decryptSecret,
  getMasterKeyStatus,
  SecretDecryptionError,
} from "./ai-crypto";
import { AiError } from "./ai-errors";
import {
  createOpenAiCompatibleClient,
  PROVIDER_ERROR_MESSAGES,
  ProviderError,
} from "./openai-compatible";
import {
  getEndpointAllowlist,
  OutboundError,
  validateEndpointUrl,
} from "./outbound-policy";
import type { HttpTransport } from "./secure-http";

export type AiConnectionTestResult =
  | {
      ok: true;
      availableModelCount: number;
      configuredModels: Array<{ modelId: string; listed: boolean }>;
    }
  | { ok: false; message: string };

/**
 * Lists the provider's models (GET /models). Uses no tokens and is not
 * counted against quotas; it works even while AI is switched off so the
 * administrator can check a provider before enabling it.
 */
export async function testAiProvider(
  actor: AiActorSnapshot,
  providerId: string,
  options: { transport?: HttpTransport; env?: NodeJS.ProcessEnv } = {},
): Promise<AiConnectionTestResult> {
  const env = options.env ?? process.env;
  const provider = await getPrismaClient().$transaction(async (transaction) => {
    await lockAndRequireAiAdmin(transaction, actor);

    return transaction.aiProvider.findUnique({
      where: { id: providerId },
      select: {
        baseUrl: true,
        isLocalEndpoint: true,
        timeoutMs: true,
        apiKeyCiphertext: true,
        apiKeyIv: true,
        apiKeyAuthTag: true,
        apiKeyKeyId: true,
        models: { select: { modelId: true }, orderBy: { modelId: "asc" } },
      },
    });
  });

  if (!provider) {
    throw new AiError("PROVIDER_NOT_FOUND");
  }

  let apiKey: string | null = null;

  if (
    provider.apiKeyCiphertext &&
    provider.apiKeyIv &&
    provider.apiKeyAuthTag &&
    provider.apiKeyKeyId
  ) {
    if (getMasterKeyStatus(env).status !== "OK") {
      return { ok: false, message: "服务器未配置 AI 主密钥，无法读取 API Key" };
    }

    try {
      apiKey = decryptSecret(
        {
          ciphertext: provider.apiKeyCiphertext,
          iv: provider.apiKeyIv,
          authTag: provider.apiKeyAuthTag,
          keyId: provider.apiKeyKeyId,
        },
        env,
      );
    } catch (error) {
      if (error instanceof SecretDecryptionError) {
        return {
          ok: false,
          message: "已保存的 API Key 无法解密（主密钥可能已更换），请重新填写",
        };
      }

      throw error;
    }
  } else if (!provider.isLocalEndpoint) {
    return { ok: false, message: "尚未填写 API Key" };
  }

  let endpoint;

  try {
    endpoint = validateEndpointUrl(provider.baseUrl, {
      isLocalEndpoint: provider.isLocalEndpoint,
      allowlist: getEndpointAllowlist(env),
    });
  } catch (error) {
    if (error instanceof OutboundError) {
      return { ok: false, message: error.message };
    }

    throw error;
  }

  try {
    const listed = await createOpenAiCompatibleClient({
      endpoint,
      apiKey,
      timeoutMs: provider.timeoutMs,
      transport: options.transport,
    }).listModels();
    const available = new Set(listed);

    return {
      ok: true,
      availableModelCount: listed.length,
      configuredModels: provider.models.map((model) => ({
        modelId: model.modelId,
        listed: available.has(model.modelId),
      })),
    };
  } catch (error) {
    if (error instanceof ProviderError) {
      return {
        ok: false,
        message: error.detail ?? PROVIDER_ERROR_MESSAGES[error.code],
      };
    }

    throw error;
  }
}
