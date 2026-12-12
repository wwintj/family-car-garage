import { z } from "zod";

import { OutboundError, type ValidatedEndpoint } from "./outbound-policy";
import { secureHttpRequest, type HttpTransport } from "./secure-http";

/** OpenAI-compatible content part; images go as base64 data URLs only. */
export type ChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type ChatMessage = {
  role: "system" | "user";
  content: string | ChatContentPart[];
};

export type ChatRequest = {
  model: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  responseFormat?: "text" | "json";
};

export type ChatResult = {
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

export type ProviderErrorCode =
  | "AUTH_FAILED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "SERVER_ERROR"
  | "INVALID_RESPONSE"
  | "OUTBOUND_BLOCKED"
  | "TIMEOUT"
  | "NETWORK";

export const PROVIDER_ERROR_MESSAGES: Record<ProviderErrorCode, string> = {
  AUTH_FAILED: "认证失败，请检查 API Key",
  BAD_REQUEST: "请求被拒绝，请检查模型 ID 与参数",
  NOT_FOUND: "接口或模型不存在，请检查 Base URL 与模型 ID",
  RATE_LIMITED: "服务商限流，请稍后重试",
  SERVER_ERROR: "服务商暂时不可用",
  INVALID_RESPONSE: "服务商返回的数据格式无法识别",
  OUTBOUND_BLOCKED: "出站请求被安全策略拦截",
  TIMEOUT: "请求超时",
  NETWORK: "网络连接失败",
};

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  /** Whether a fallback model may be tried. */
  readonly retryable: boolean;
  /** Safe detail (outbound policy message), never a raw response body. */
  readonly detail: string | null;

  constructor(code: ProviderErrorCode, detail: string | null = null) {
    super(code);
    this.name = "ProviderError";
    this.code = code;
    this.retryable =
      code === "RATE_LIMITED" ||
      code === "SERVER_ERROR" ||
      code === "TIMEOUT" ||
      code === "NETWORK";
    this.detail = detail;
  }
}

const chatResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
    })
    .nullable()
    .optional(),
});

const modelListSchema = z.object({
  data: z.array(z.object({ id: z.string() })),
});

function classifyStatus(status: number): ProviderError | null {
  if (status >= 200 && status < 300) {
    return null;
  }

  if (status === 401 || status === 403) {
    return new ProviderError("AUTH_FAILED");
  }

  if (status === 404) {
    return new ProviderError("NOT_FOUND");
  }

  if (status === 429) {
    return new ProviderError("RATE_LIMITED");
  }

  if (status >= 500) {
    return new ProviderError("SERVER_ERROR");
  }

  return new ProviderError("BAD_REQUEST");
}

function fromOutbound(error: unknown): ProviderError {
  if (error instanceof OutboundError) {
    switch (error.code) {
      case "TIMEOUT":
        return new ProviderError("TIMEOUT");
      case "NETWORK_ERROR":
      case "DNS_FAILED":
        return new ProviderError("NETWORK", error.message);
      case "RESPONSE_TOO_LARGE":
        return new ProviderError("INVALID_RESPONSE", error.message);
      default:
        return new ProviderError("OUTBOUND_BLOCKED", error.message);
    }
  }

  return new ProviderError("NETWORK");
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new ProviderError("INVALID_RESPONSE");
  }
}

export type OpenAiCompatibleClientOptions = {
  endpoint: ValidatedEndpoint;
  apiKey: string | null;
  timeoutMs: number;
  transport?: HttpTransport;
};

export function createOpenAiCompatibleClient(
  options: OpenAiCompatibleClientOptions,
) {
  const transport = options.transport ?? secureHttpRequest;
  const headers: Record<string, string> = {
    accept: "application/json",
    "content-type": "application/json",
    "user-agent": "family-car-garage",
  };

  if (options.apiKey) {
    headers.authorization = `Bearer ${options.apiKey}`;
  }

  async function send(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<unknown> {
    let response;

    try {
      response = await transport({
        endpoint: options.endpoint,
        path,
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        timeoutMs: options.timeoutMs,
      });
    } catch (error) {
      throw fromOutbound(error);
    }

    const statusError = classifyStatus(response.status);

    if (statusError) {
      throw statusError;
    }

    return parseJson(response.body);
  }

  return {
    async chat(request: ChatRequest): Promise<ChatResult> {
      const json = await send("POST", "/chat/completions", {
        model: request.model,
        messages: request.messages,
        max_tokens: request.maxOutputTokens,
        stream: false,
        ...(request.responseFormat === "json"
          ? { response_format: { type: "json_object" } }
          : {}),
      });
      const parsed = chatResponseSchema.safeParse(json);

      if (!parsed.success) {
        throw new ProviderError("INVALID_RESPONSE");
      }

      return {
        text: parsed.data.choices[0]!.message.content ?? "",
        inputTokens: parsed.data.usage?.prompt_tokens ?? null,
        outputTokens: parsed.data.usage?.completion_tokens ?? null,
      };
    },

    async listModels(): Promise<string[]> {
      const json = await send("GET", "/models");
      const parsed = modelListSchema.safeParse(json);

      if (!parsed.success) {
        throw new ProviderError("INVALID_RESPONSE");
      }

      return parsed.data.data.map((model) => model.id);
    },
  };
}

export type OpenAiCompatibleClient = ReturnType<
  typeof createOpenAiCompatibleClient
>;
