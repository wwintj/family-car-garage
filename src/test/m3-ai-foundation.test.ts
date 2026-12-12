import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { redactSensitiveText } from "@/lib/ai-redaction";
import { missingCapabilities } from "@/lib/ai-tasks";
import {
  businessMonth,
  calculateCost,
  decideReservation,
  estimateInputTokens,
  PROMPT_OVERHEAD_TOKENS,
  type ModelPricing,
  type QuotaSettings,
  type QuotaState,
} from "@/server/ai/ai-cost";
import {
  decryptSecret,
  encryptSecret,
  getMasterKeyStatus,
  maskSecret,
  SecretDecryptionError,
} from "@/server/ai/ai-crypto";
import { canConfigureAi, canUseAi } from "@/server/ai/ai-policy";
import {
  checkFallbackUsability,
  resolveRouteCandidates,
  type RoutableModel,
} from "@/server/ai/ai-routing";
import {
  aiAskSchema,
  aiModelSchema,
  aiRouteSchema,
  aiSettingsSchema,
  createAiProviderSchema,
  updateAiProviderSchema,
} from "@/server/ai/ai-validation";
import {
  createOpenAiCompatibleClient,
  ProviderError,
} from "@/server/ai/openai-compatible";
import {
  isAddressAllowed,
  OutboundError,
  parseEndpointAllowlist,
  validateEndpointUrl,
} from "@/server/ai/outbound-policy";
import {
  secureHttpRequest,
  type HttpTransport,
  type SecureHttpRequest,
} from "@/server/ai/secure-http";

const Decimal = Prisma.Decimal;

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const envWithKey = (key = randomBytes(32)) =>
  ({ AI_MASTER_KEY: key.toString("base64") }) as unknown as NodeJS.ProcessEnv;

describe("API key encryption", () => {
  it("round-trips and never stores the plaintext", () => {
    const env = envWithKey();
    const secret = "sk-test-0123456789abcdef";
    const encrypted = encryptSecret(secret, env);

    expect(encrypted.ciphertext).not.toContain(secret);
    expect(JSON.stringify(encrypted)).not.toContain(secret);
    expect(encrypted.last4).toBe("cdef");
    expect(maskSecret(encrypted.last4)).toBe("••••cdef");
    expect(decryptSecret(encrypted, env)).toBe(secret);
  });

  it("uses a fresh IV each time", () => {
    const env = envWithKey();
    const first = encryptSecret("same", env);
    const second = encryptSecret("same", env);

    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
  });

  it("detects a changed master key and tampered data", () => {
    const env = envWithKey();
    const encrypted = encryptSecret("sk-test-value", env);

    expect(() => decryptSecret(encrypted, envWithKey())).toThrow(
      expect.objectContaining({ code: "KEY_MISMATCH" }),
    );

    const flipped = Buffer.from(encrypted.ciphertext, "base64");
    flipped[0] = flipped[0]! ^ 0xff;

    for (const tampered of [
      { ...encrypted, ciphertext: flipped.toString("base64") },
      { ...encrypted, authTag: Buffer.alloc(16).toString("base64") },
      { ...encrypted, iv: randomBytes(12).toString("base64") },
    ]) {
      expect(() => decryptSecret(tampered, env)).toThrow(SecretDecryptionError);
    }
  });

  it("reports a missing or malformed master key without exposing it", () => {
    expect(getMasterKeyStatus({} as unknown as NodeJS.ProcessEnv)).toEqual({
      status: "MISSING",
    });
    expect(
      getMasterKeyStatus({
        AI_MASTER_KEY: "short",
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ status: "INVALID" });
    expect(
      getMasterKeyStatus({
        AI_MASTER_KEY: randomBytes(16).toString("base64"),
      } as unknown as NodeJS.ProcessEnv),
    ).toEqual({ status: "INVALID" });

    const status = getMasterKeyStatus(envWithKey());
    expect(status.status).toBe("OK");
    expect(JSON.stringify(status)).toMatch(/"keyId":"[0-9a-f]{16}"/);
    expect(() =>
      encryptSecret("x", {} as unknown as NodeJS.ProcessEnv),
    ).toThrow();
  });
});

describe("outbound address policy", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "100.64.0.1",
    "169.254.10.10",
    "198.18.0.1",
    "0.0.0.0",
    "255.255.255.255",
    "::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "64:ff9b::a00:1",
    "::",
  ])("blocks non-public address %s for public endpoints", (address) => {
    expect(isAddressAllowed(address, false)).toBe(false);
  });

  it.each(["1.1.1.1", "8.8.8.8", "203.0.114.1", "2606:4700::1111"])(
    "allows public address %s",
    (address) => {
      expect(isAddressAllowed(address, false)).toBe(true);
    },
  );

  it("always blocks cloud metadata, even for allowlisted local endpoints", () => {
    for (const address of [
      "169.254.169.254",
      "::ffff:169.254.169.254",
      "fd00:ec2::254",
      "100.100.100.200",
    ]) {
      expect(isAddressAllowed(address, true)).toBe(false);
    }

    expect(isAddressAllowed("127.0.0.1", true)).toBe(true);
    expect(isAddressAllowed("192.168.1.20", true)).toBe(true);
  });

  it("rejects unsafe base URLs before any request", () => {
    const allowlist = parseEndpointAllowlist(
      " 127.0.0.1:11434 ,LOCALHOST:8080",
    );
    const check = (url: string, isLocalEndpoint = false) => {
      try {
        validateEndpointUrl(url, { isLocalEndpoint, allowlist });
        return "OK";
      } catch (error) {
        return (error as OutboundError).code;
      }
    };

    expect(check("https://api.example.com/v1")).toBe("OK");
    expect(check("http://api.example.com/v1")).toBe("PROTOCOL_NOT_ALLOWED");
    expect(check("ftp://api.example.com")).toBe("PROTOCOL_NOT_ALLOWED");
    expect(check("https://user:pass@api.example.com")).toBe(
      "CREDENTIALS_IN_URL",
    );
    expect(check("https://api.example.com/v1?x=1")).toBe("INVALID_URL");
    expect(check("not a url")).toBe("INVALID_URL");
    expect(check("https://169.254.169.254/latest")).toBe("ADDRESS_BLOCKED");
    expect(check("https://127.0.0.1/v1")).toBe("ADDRESS_BLOCKED");
    expect(check("https://[::1]/v1")).toBe("ADDRESS_BLOCKED");
    expect(check("https://10.0.0.5/v1")).toBe("ADDRESS_BLOCKED");
    expect(check("http://127.0.0.1:11434/v1", true)).toBe("OK");
    expect(check("http://localhost:8080/v1", true)).toBe("OK");
    expect(check("http://127.0.0.1:9999/v1", true)).toBe("NOT_ALLOWLISTED");
    expect(check("https://api.example.com/v1", true)).toBe("NOT_ALLOWLISTED");
  });
});

describe("secure HTTP transport", () => {
  let server: http.Server;
  let port = 0;

  beforeAll(async () => {
    server = http.createServer((request, response) => {
      switch (request.url) {
        case "/v1/ok":
          response.writeHead(200, { "content-type": "application/json" });
          response.end(JSON.stringify({ ok: true }));
          break;
        case "/v1/redirect":
          response.writeHead(302, { location: "http://169.254.169.254/" });
          response.end();
          break;
        case "/v1/large":
          response.writeHead(200);
          response.end("x".repeat(5000));
          break;
        case "/v1/slow":
          setTimeout(() => {
            response.writeHead(200);
            response.end("{}");
          }, 500);
          break;
        default:
          response.writeHead(404);
          response.end();
      }
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const local = (pathname: string, allowPrivateNetwork = true) =>
    ({
      endpoint: {
        url: new URL(`http://127.0.0.1:${port}/v1`),
        allowPrivateNetwork,
      },
      path: pathname,
      method: "GET",
      headers: {},
      timeoutMs: 2000,
    }) satisfies SecureHttpRequest;

  it("reaches an allowlisted local endpoint", async () => {
    await expect(secureHttpRequest(local("/ok"))).resolves.toEqual({
      status: 200,
      body: '{"ok":true}',
    });
  });

  it("blocks a private IP literal when private networks are not allowed", async () => {
    await expect(secureHttpRequest(local("/ok", false))).rejects.toMatchObject({
      code: "ADDRESS_BLOCKED",
    });
  });

  it("refuses to follow redirects", async () => {
    await expect(secureHttpRequest(local("/redirect"))).rejects.toMatchObject({
      code: "REDIRECT_BLOCKED",
    });
  });

  it("aborts oversized responses and slow requests", async () => {
    await expect(
      secureHttpRequest({ ...local("/large"), maxResponseBytes: 100 }),
    ).rejects.toMatchObject({ code: "RESPONSE_TOO_LARGE" });
    await expect(
      secureHttpRequest({ ...local("/slow"), timeoutMs: 100 }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("checks the addresses a hostname resolves to at connect time", async () => {
    const byName = (allowPrivateNetwork: boolean, addresses: string[]) =>
      secureHttpRequest({
        ...local("/ok"),
        endpoint: {
          url: new URL(`http://model.example:${port}/v1`),
          allowPrivateNetwork,
        },
        resolveAll: async () =>
          addresses.map((address) => ({
            address,
            family: address.includes(":") ? 6 : 4,
          })),
      });

    // A public-looking name that resolves (or rebinds) to loopback is blocked.
    await expect(byName(false, ["127.0.0.1"])).rejects.toMatchObject({
      code: "ADDRESS_BLOCKED",
    });
    // Any blocked address among several is enough to refuse.
    await expect(byName(false, ["1.1.1.1", "10.0.0.1"])).rejects.toMatchObject({
      code: "ADDRESS_BLOCKED",
    });
    // Metadata stays blocked for local endpoints.
    await expect(byName(true, ["169.254.169.254"])).rejects.toMatchObject({
      code: "ADDRESS_BLOCKED",
    });
    // An allowlisted local endpoint may resolve to loopback.
    await expect(byName(true, ["127.0.0.1"])).resolves.toMatchObject({
      status: 200,
    });
  });
});

describe("OpenAI-compatible adapter", () => {
  const endpoint = {
    url: new URL("https://api.example.com/v1"),
    allowPrivateNetwork: false,
  };

  function fakeTransport(status: number, body: unknown) {
    const calls: SecureHttpRequest[] = [];
    const transport: HttpTransport = async (request) => {
      calls.push(request);
      return {
        status,
        body: typeof body === "string" ? body : JSON.stringify(body),
      };
    };
    return { calls, transport };
  }

  it("sends a chat completion and parses text and usage", async () => {
    const { calls, transport } = fakeTransport(200, {
      choices: [{ message: { content: "你好" } }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    });
    const client = createOpenAiCompatibleClient({
      endpoint,
      apiKey: "sk-test",
      timeoutMs: 5000,
      transport,
    });

    await expect(
      client.chat({
        model: "test-model",
        messages: [{ role: "user", content: "hi" }],
        maxOutputTokens: 64,
      }),
    ).resolves.toEqual({ text: "你好", inputTokens: 12, outputTokens: 3 });

    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/chat/completions",
      timeoutMs: 5000,
      headers: { authorization: "Bearer sk-test" },
    });
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      model: "test-model",
      messages: [{ role: "user", content: "hi" }],
      max_tokens: 64,
      stream: false,
    });
  });

  it("tolerates missing usage and omits auth without a key", async () => {
    const { calls, transport } = fakeTransport(200, {
      choices: [{ message: { content: null } }],
    });
    const result = await createOpenAiCompatibleClient({
      endpoint,
      apiKey: null,
      timeoutMs: 1000,
      transport,
    }).chat({ model: "m", messages: [], maxOutputTokens: 1 });

    expect(result).toEqual({ text: "", inputTokens: null, outputTokens: null });
    expect(calls[0]!.headers.authorization).toBeUndefined();
  });

  it.each([
    [401, "AUTH_FAILED", false],
    [403, "AUTH_FAILED", false],
    [400, "BAD_REQUEST", false],
    [404, "NOT_FOUND", false],
    [429, "RATE_LIMITED", true],
    [500, "SERVER_ERROR", true],
    [503, "SERVER_ERROR", true],
  ] as const)("classifies HTTP %i as %s", async (status, code, retryable) => {
    const { transport } = fakeTransport(status, { error: "secret detail" });
    const error = await createOpenAiCompatibleClient({
      endpoint,
      apiKey: "k",
      timeoutMs: 1000,
      transport,
    })
      .chat({ model: "m", messages: [], maxOutputTokens: 1 })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ code, retryable });
    expect(String((error as ProviderError).detail)).not.toContain("secret");
  });

  it("rejects malformed responses and maps transport failures", async () => {
    for (const body of ["not json", { choices: [] }, { nope: true }]) {
      const { transport } = fakeTransport(200, body);
      await expect(
        createOpenAiCompatibleClient({
          endpoint,
          apiKey: "k",
          timeoutMs: 1000,
          transport,
        }).chat({ model: "m", messages: [], maxOutputTokens: 1 }),
      ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    }

    const failing =
      (code: OutboundError["code"]): HttpTransport =>
      async () => {
        throw new OutboundError(code);
      };
    const run = (code: OutboundError["code"]) =>
      createOpenAiCompatibleClient({
        endpoint,
        apiKey: "k",
        timeoutMs: 1000,
        transport: failing(code),
      }).listModels();

    await expect(run("TIMEOUT")).rejects.toMatchObject({
      code: "TIMEOUT",
      retryable: true,
    });
    await expect(run("ADDRESS_BLOCKED")).rejects.toMatchObject({
      code: "OUTBOUND_BLOCKED",
      retryable: false,
    });
    await expect(run("REDIRECT_BLOCKED")).rejects.toMatchObject({
      code: "OUTBOUND_BLOCKED",
      retryable: false,
    });
  });

  it("lists models for the connection test", async () => {
    const { calls, transport } = fakeTransport(200, {
      data: [{ id: "a" }, { id: "b" }],
    });

    await expect(
      createOpenAiCompatibleClient({
        endpoint,
        apiKey: "k",
        timeoutMs: 1000,
        transport,
      }).listModels(),
    ).resolves.toEqual(["a", "b"]);
    expect(calls[0]).toMatchObject({ method: "GET", path: "/models" });
  });
});

describe("task routing", () => {
  const model = (
    id: string,
    providerId: string,
    overrides: Partial<RoutableModel> = {},
  ): RoutableModel => ({
    id,
    modelId: id,
    displayName: id,
    isEnabled: true,
    supportsVision: false,
    supportsJson: false,
    supportsTools: false,
    provider: { id: providerId, name: providerId, isEnabled: true },
    ...overrides,
  });

  it("uses the primary first and a same-provider fallback second", () => {
    const route = {
      primaryModel: model("a", "p1"),
      fallbackModel: model("b", "p1"),
      allowCrossProviderFallback: false,
    };

    expect(
      resolveRouteCandidates("GENERAL_CHAT", route).map((item) => [
        item.model.id,
        item.isFallback,
      ]),
    ).toEqual([
      ["a", false],
      ["b", true],
    ]);
  });

  it("never sends data to another provider unless explicitly allowed", () => {
    const route = {
      primaryModel: model("a", "p1"),
      fallbackModel: model("b", "p2"),
      allowCrossProviderFallback: false,
    };

    expect(checkFallbackUsability("GENERAL_CHAT", route)).toBe(
      "CROSS_PROVIDER_NOT_ALLOWED",
    );
    expect(resolveRouteCandidates("GENERAL_CHAT", route)).toHaveLength(1);
    expect(
      resolveRouteCandidates("GENERAL_CHAT", {
        ...route,
        allowCrossProviderFallback: true,
      }),
    ).toHaveLength(2);
  });

  it("skips disabled models, disabled providers and missing capabilities", () => {
    expect(
      resolveRouteCandidates("GENERAL_CHAT", {
        primaryModel: model("a", "p1", { isEnabled: false }),
        fallbackModel: model("b", "p1", {
          provider: { id: "p1", name: "p1", isEnabled: false },
        }),
        allowCrossProviderFallback: false,
      }),
    ).toEqual([]);
    expect(missingCapabilities("VISION_OCR", model("a", "p"))).toEqual([
      "vision",
    ]);
    expect(
      resolveRouteCandidates("VISION_OCR", {
        primaryModel: model("a", "p1"),
        fallbackModel: model("b", "p1", { supportsVision: true }),
        allowCrossProviderFallback: false,
      }).map((item) => item.model.id),
    ).toEqual(["b"]);
  });
});

describe("quota and cost", () => {
  const priced: ModelPricing = {
    inputPricePerMillion: new Decimal("2"),
    outputPricePerMillion: new Decimal("8"),
    priceCurrency: "CNY",
    maxOutputTokens: 1000,
  };
  const unpriced: ModelPricing = {
    ...priced,
    inputPricePerMillion: null,
    outputPricePerMillion: null,
  };
  const settings: QuotaSettings = {
    monthlyBudget: null,
    budgetCurrency: "CNY",
    perUserMonthlyRequestLimit: null,
    maxConcurrentPerUser: 2,
  };
  const idle: QuotaState = {
    userActiveRequests: 0,
    userMonthRequests: 0,
    settledCost: new Decimal(0),
    reservedCost: new Decimal(0),
  };

  it("calculates cost with Decimal precision, rounding up", () => {
    expect(calculateCost(priced, 1000, 500)?.toString()).toBe("0.006");
    expect(calculateCost(priced, 1, 0)?.toString()).toBe("0.000002");
    expect(calculateCost(priced, 1, 1)?.toString()).toBe("0.00001");
    expect(
      calculateCost(
        { ...priced, inputPricePerMillion: new Decimal("0.0001") },
        1,
        0,
      )?.toString(),
    ).toBe("0.000001");
    expect(calculateCost(unpriced, 1000, 1000)).toBeNull();
  });

  it("estimates input tokens conservatively (one per character)", () => {
    expect(estimateInputTokens(["你好", "abc"])).toBe(
      5 + PROMPT_OVERHEAD_TOKENS,
    );
  });

  it("enforces concurrency and the monthly request limit", () => {
    expect(
      decideReservation(
        settings,
        { ...idle, userActiveRequests: 2 },
        priced,
        100,
      ),
    ).toEqual({ ok: false, code: "CONCURRENCY_LIMIT" });
    expect(
      decideReservation(
        { ...settings, perUserMonthlyRequestLimit: 5 },
        { ...idle, userMonthRequests: 5 },
        priced,
        100,
      ),
    ).toEqual({ ok: false, code: "USER_QUOTA_EXCEEDED" });
  });

  it("refuses budget checks it cannot make honestly", () => {
    const budgeted = { ...settings, monthlyBudget: new Decimal("10") };

    expect(decideReservation(budgeted, idle, unpriced, 100)).toEqual({
      ok: false,
      code: "BUDGET_PRICE_UNKNOWN",
    });
    expect(
      decideReservation(
        budgeted,
        idle,
        { ...priced, priceCurrency: "USD" },
        100,
      ),
    ).toEqual({ ok: false, code: "BUDGET_PRICE_UNKNOWN" });
    // Without a budget, unknown prices are allowed and marked as unknown.
    expect(decideReservation(settings, idle, unpriced, 100)).toEqual({
      ok: true,
      reservedCost: null,
      currency: "CNY",
      costKnown: false,
    });
  });

  it("counts settled cost, in-flight reservations and this request", () => {
    const budgeted = { ...settings, monthlyBudget: new Decimal("1") };
    // Max cost of this request: (1000 * 2 + 1000 * 8) / 1e6 = 0.01
    const near = {
      ...idle,
      settledCost: new Decimal("0.98"),
      reservedCost: new Decimal("0.01"),
    };

    expect(decideReservation(budgeted, near, priced, 1000)).toMatchObject({
      ok: true,
      reservedCost: new Decimal("0.01"),
    });
    expect(
      decideReservation(
        budgeted,
        { ...near, reservedCost: new Decimal("0.011") },
        priced,
        1000,
      ),
    ).toEqual({ ok: false, code: "BUDGET_EXCEEDED" });
  });

  it("uses the Asia/Shanghai business month", () => {
    expect(businessMonth(new Date("2026-12-31T15:59:59Z"))).toBe("2026-12");
    expect(businessMonth(new Date("2026-12-31T16:00:00Z"))).toBe("2027-01");
  });
});

describe("redaction before sending", () => {
  it("masks VINs, plates and mobile numbers", () => {
    const result = redactSensitiveText(
      "我的车 VIN 是 LTESTAB10N0000325，车牌京A12345，新能源粤B·D12345，电话 138 1234 5678。",
    );

    expect(result.text).toBe(
      "我的车 VIN 是 [VIN已遮蔽]，车牌[车牌已遮蔽]，新能源[车牌已遮蔽]，电话 [手机号已遮蔽]。",
    );
    expect(result.count).toBe(4);
    expect(result.kinds.sort()).toEqual(["PHONE", "PLATE", "VIN"]);
  });

  it("leaves ordinary text alone", () => {
    const text = "机油 5W-30，容量 4.5 L，每 10000 公里保养一次。";
    expect(redactSensitiveText(text)).toEqual({ text, count: 0, kinds: [] });
  });
});

describe("AI permissions and input validation", () => {
  const user = (role: "SUPER_ADMIN" | "MEMBER", overrides = {}) => ({
    role,
    status: "ACTIVE" as const,
    mustChangePassword: false,
    ...overrides,
  });

  it("limits configuration to active super admins", () => {
    expect(canConfigureAi(user("SUPER_ADMIN"))).toBe(true);
    expect(canConfigureAi(user("MEMBER"))).toBe(false);
    expect(canConfigureAi(user("SUPER_ADMIN", { status: "DISABLED" }))).toBe(
      false,
    );
    expect(
      canConfigureAi(user("SUPER_ADMIN", { mustChangePassword: true })),
    ).toBe(false);
  });

  it("lets members use AI only when allowed", () => {
    expect(canUseAi(user("MEMBER"), { allowMembers: false })).toBe(false);
    expect(canUseAi(user("MEMBER"), { allowMembers: true })).toBe(true);
    expect(canUseAi(user("SUPER_ADMIN"), { allowMembers: false })).toBe(true);
    expect(
      canUseAi(user("MEMBER", { mustChangePassword: true }), {
        allowMembers: true,
      }),
    ).toBe(false);
  });

  it("validates settings, providers, models, routes and prompts", () => {
    expect(
      aiSettingsSchema.safeParse({
        isEnabled: true,
        allowMembers: false,
        monthlyBudget: "12.5",
        budgetCurrency: "cny",
        perUserMonthlyRequestLimit: null,
        maxConcurrentPerUser: 2,
      }),
    ).toMatchObject({ success: true, data: { budgetCurrency: "CNY" } });
    expect(
      aiSettingsSchema.safeParse({
        isEnabled: true,
        allowMembers: false,
        monthlyBudget: "1.234",
        budgetCurrency: "CNY",
        perUserMonthlyRequestLimit: null,
        maxConcurrentPerUser: 2,
      }).success,
    ).toBe(false);

    const provider = {
      name: "测试服务",
      baseUrl: "https://api.example.com/v1",
      isLocalEndpoint: false,
      timeoutMs: 30000,
      isEnabled: true,
    };
    expect(
      createAiProviderSchema.safeParse({ ...provider, apiKey: "sk test" })
        .success,
    ).toBe(false);
    expect(
      updateAiProviderSchema.safeParse({ ...provider, apiKeyAction: "replace" })
        .success,
    ).toBe(false);
    expect(
      updateAiProviderSchema.safeParse({ ...provider, apiKeyAction: "keep" })
        .success,
    ).toBe(true);
    expect(
      createAiProviderSchema.safeParse({ ...provider, timeoutMs: 500000 })
        .success,
    ).toBe(false);

    const model = {
      modelId: "test-model",
      displayName: "测试模型",
      supportsVision: false,
      supportsJson: true,
      supportsTools: false,
      inputPricePerMillion: "",
      outputPricePerMillion: "1.5",
      priceCurrency: "cny",
      maxOutputTokens: 512,
      isEnabled: true,
    };
    expect(aiModelSchema.safeParse(model)).toMatchObject({
      success: true,
      data: { inputPricePerMillion: null, priceCurrency: "CNY" },
    });
    expect(
      aiModelSchema.safeParse({ ...model, modelId: "a\u0000b" }).success,
    ).toBe(false);

    expect(
      aiRouteSchema.safeParse({
        primaryModelId: "abc",
        fallbackModelId: "abc",
        allowCrossProviderFallback: false,
      }).success,
    ).toBe(false);
    expect(
      aiAskSchema.safeParse({ task: "GENERAL_CHAT", prompt: "  " }).success,
    ).toBe(false);
    expect(
      aiAskSchema.safeParse({ task: "VISION_OCR", prompt: "hi" }).success,
    ).toBe(false);
    expect(
      aiAskSchema.safeParse({ task: "GENERAL_CHAT", prompt: "x".repeat(4001) })
        .success,
    ).toBe(false);
  });
});

function listFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const full = path.join(directory, entry);
    return statSync(full).isDirectory() ? listFiles(full) : [full];
  });
}

describe("AI isolation from core features", () => {
  it("core modules and routes never import the AI layer", () => {
    const roots = [
      "src/server/auth",
      "src/server/admin",
      "src/server/dashboard",
      "src/server/db",
      "src/server/energy-records",
      "src/server/service-items",
      "src/server/service-records",
      "src/server/vehicle-observations",
      "src/server/vehicle-specs",
      "src/server/vehicles",
      "src/server/vin",
      "src/app/api/auth",
      "src/app/api/vehicles",
      "src/app/api/admin/vehicles",
      "src/app/api/admin/users",
      "src/app/dashboard/vehicles",
      "src/app/dashboard/users",
    ];

    for (const root of roots) {
      for (const file of listFiles(path.resolve(process.cwd(), root))) {
        expect(readFileSync(file, "utf8"), file).not.toMatch(
          /@\/server\/ai\/|@\/components\/ai\//,
        );
      }
    }
  });

  it("the dashboard layout only uses the never-throwing visibility check", () => {
    const layout = readSource("src/app/dashboard/layout.tsx");
    const queries = readSource("src/server/ai/ai-queries.ts");
    const visibility = queries.slice(
      queries.indexOf("export async function isAiAssistantVisible"),
    );

    expect(layout.match(/@\/server\/ai\//g)).toHaveLength(1);
    expect(layout).toContain(
      'import { isAiAssistantVisible } from "@/server/ai/ai-queries";',
    );
    expect(visibility).toContain("try {");
    expect(visibility).toContain("} catch {\n    return false;");
  });

  it("the settings page is super-admin only and returns 404 otherwise", () => {
    const page = readSource("src/app/dashboard/ai/settings/page.tsx");

    expect(page).toContain('user.role !== "SUPER_ADMIN"');
    expect(page).toContain("notFound()");
  });

  it("model output is rendered as text, never as HTML", () => {
    // M11: the M3 single-turn page became the Copilot page (same rule).
    const assistant = readSource("src/components/ai/copilot-page.tsx");

    expect(assistant).not.toContain("dangerouslySetInnerHTML");
    expect(assistant).toContain("whitespace-pre-wrap");
  });

  it("AI routes reuse the origin check and the authenticated user", () => {
    const http = readSource("src/server/ai/ai-http.ts");

    expect(http).toContain("isTrustedRequestOrigin(request)");
    expect(http).toContain("await requireUser()");
    expect(http).toContain("PasswordChangeRequiredError");

    for (const file of listFiles(
      path.resolve(process.cwd(), "src/app/api/ai"),
    ).concat(listFiles(path.resolve(process.cwd(), "src/app/api/admin/ai")))) {
      const source = readFileSync(file, "utf8");
      expect(source, file).toContain("withAiRoute");
      expect(source, file).not.toMatch(/console\.(log|info|debug)/);
    }
  });

  it("documents the AI environment variables without values", () => {
    const example = readSource(".env.example");

    expect(example).toMatch(/^AI_MASTER_KEY=$/m);
    expect(example).toMatch(/^AI_LOCAL_ENDPOINT_ALLOWLIST=$/m);
  });
});

describe("M3 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261212150000_ai_foundation/migration.sql",
  );

  it("leaves every earlier migration untouched", () => {
    const expected: Record<string, string> = {
      "20260729094500_auth_core":
        "9e4e8a1410b4584ad51c516fa0c62cbbef93c50a68406df2c187a0e65852f5de",
      "20260729230000_add_user_management_audit_actions":
        "57e5b4a84e879ac2bc8459ce4198619550fc74112db82da0989b7a954d343f27",
      "20260730013000_vehicle_2a":
        "8ce9e37f2dea7d4075b0a439032cafb43c1d0338884d76a7fb8c2b3a295eac40",
      "20260730120000_vehicle_2b_energy_records":
        "adaacaa2e7098871b252c4b88cbaaa397c6bae3b837cb9001ef4a06b7119125e",
      "20260730195000_vehicle_2b1_optional_fuel_fields":
        "94df64027a5a08d6d4792fb6506ce2d4fb205100645ae607e0a3a0d9c8fd28f1",
      "20260730223000_vehicle_2c_service_records":
        "99953d6927324ec0e995f773ee95c00eda419435cabbc23e9fa09e8eb80411a2",
      "20260805143600_vehicle_2d_service_items":
        "dd8064b4e17a203c9f05935bb102053072deedf28e1d1d2077106a059ef4d92f",
      "20261212090000_vehicle_m2_specs_observations":
        "987a87526e982e1e2027119bc0728bad42b4fe44b338c69ec943d1fa28b00805",
    };

    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex"), name).toBe(
        hash,
      );
    }
  });

  it("appends four AI audit actions after the existing 24", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(28);
    expect(actions?.slice(21, 24)).toEqual([
      "VEHICLE_SPEC_CHANGED",
      "VEHICLE_OBSERVATION_CREATED",
      "VEHICLE_OBSERVATION_CORRECTED",
    ]);
    expect(actions?.slice(24)).toEqual([
      "AI_SETTINGS_CHANGED",
      "AI_PROVIDER_CHANGED",
      "AI_MODEL_CHANGED",
      "AI_ROUTE_CHANGED",
    ]);
  });

  it("only adds tables, keeps AI off by default and protects usage rows", () => {
    expect(migration).not.toMatch(/DROP |ALTER TABLE `(?!AuditLog`|Ai)/);
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(5);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(5);
    expect(migration).toMatch(
      /INSERT INTO `AiSetting`[\s\S]*VALUES \('global', false, false/,
    );
    expect(migration).toContain("CREATE TRIGGER `AiUsage_prevent_delete`");
    expect(migration).toContain(
      "CREATE TRIGGER `AiUsage_prevent_settled_update`",
    );
    expect(migration).toContain("IF OLD.`status` <> 'RESERVED'");
    // No column could hold a plaintext key.
    expect(migration).not.toMatch(/`apiKey`\s/);
    expect(migration).toContain("`apiKeyCiphertext` TEXT NULL");
  });
});
