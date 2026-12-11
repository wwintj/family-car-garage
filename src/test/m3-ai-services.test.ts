import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import type { HttpTransport, SecureHttpRequest } from "@/server/ai/secure-http";

/**
 * In-memory stand-in for the Prisma client, covering the calls the AI
 * services make. Synthetic data only; no network, no real keys.
 */
type Row = Record<string, unknown>;

type FakeDb = {
  users: Map<string, Row>;
  setting: Row | null;
  providers: Row[];
  models: Row[];
  routes: Row[];
  usages: Row[];
  audit: Row[];
  seq: number;
};

let db: FakeDb;

/** Arguments of the Prisma calls the fake supports. */
type Args = {
  where: Row & { id: string; task: string };
  data: Row;
  create: Row;
  update: Row;
  _sum: Row;
};

type Condition = { in?: unknown[]; lt?: Date; not?: unknown };

const nextId = (prefix: string) => `${prefix}${++db.seq}`;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];

    if (
      condition &&
      typeof condition === "object" &&
      !(condition instanceof Date)
    ) {
      const { in: oneOf, lt, not } = condition as Condition;
      if (oneOf) return oneOf.includes(value);
      if (lt) return (value as Date) < lt;
      if ("not" in condition) return value !== not;
    }

    return value === condition;
  });
}

function withProvider(model: Row) {
  return {
    ...model,
    provider: db.providers.find((provider) => provider.id === model.providerId),
  };
}

function routeView(route: Row) {
  const find = (id: string | null) =>
    id ? withProvider(db.models.find((model) => model.id === id)!) : null;

  return {
    ...route,
    primaryModel: find(route.primaryModelId as string | null),
    fallbackModel: find(route.fallbackModelId as string | null),
  };
}

function createClient() {
  const client: Row = {
    $queryRaw: async () => [],
    session: {
      findUnique: async ({ where }: Args) => ({
        userId: where.id.replace("session-", ""),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    },
    user: {
      findUnique: async ({ where }: Args) => db.users.get(where.id) ?? null,
    },
    aiSetting: {
      findUnique: async () => db.setting,
      upsert: async () => {
        db.setting ??= {
          id: "global",
          isEnabled: false,
          allowMembers: false,
          monthlyBudget: null,
          budgetCurrency: "CNY",
          perUserMonthlyRequestLimit: null,
          maxConcurrentPerUser: 2,
        };
        return db.setting;
      },
      update: async ({ data }: Args) => Object.assign(db.setting!, data),
    },
    aiProvider: {
      create: async ({ data }: Args) => {
        if (db.providers.some((provider) => provider.name === data.name)) {
          throw new Prisma.PrismaClientKnownRequestError("dup", {
            code: "P2002",
            clientVersion: "test",
          });
        }
        const row = { id: nextId("prov"), ...data };
        db.providers.push(row);
        return { id: row.id };
      },
      findUnique: async ({ where }: Args) => {
        const provider = db.providers.find((item) => item.id === where.id);
        if (!provider) return null;
        const models = db.models.filter(
          (model) => model.providerId === provider.id,
        );
        return { ...provider, models, _count: { models: models.length } };
      },
      update: async ({ where, data }: Args) =>
        Object.assign(
          db.providers.find((item) => item.id === where.id)!,
          data,
        ),
      delete: async ({ where }: Args) => {
        db.providers = db.providers.filter((item) => item.id !== where.id);
      },
      findMany: async () =>
        db.providers.map((provider) => ({
          ...provider,
          models: db.models.filter((model) => model.providerId === provider.id),
        })),
    },
    aiModel: {
      create: async ({ data }: Args) => {
        const row = { id: nextId("model"), ...data };
        db.models.push(row);
        return { id: row.id };
      },
      findUnique: async ({ where }: Args) => {
        const model = db.models.find((item) => item.id === where.id);
        if (!model) return null;
        return {
          ...withProvider(model),
          _count: {
            primaryRoutes: db.routes.filter(
              (route) => route.primaryModelId === model.id,
            ).length,
            fallbackRoutes: db.routes.filter(
              (route) => route.fallbackModelId === model.id,
            ).length,
          },
        };
      },
      update: async ({ where, data }: Args) =>
        Object.assign(
          db.models.find((item) => item.id === where.id)!,
          data,
        ),
      delete: async ({ where }: Args) => {
        db.models = db.models.filter((item) => item.id !== where.id);
      },
    },
    aiTaskRoute: {
      findUnique: async ({ where }: Args) => {
        const route = db.routes.find((item) => item.task === where.task);
        return route ? routeView(route) : null;
      },
      upsert: async ({ where, create, update }: Args) => {
        const route = db.routes.find((item) => item.task === where.task);
        if (route) return Object.assign(route, update);
        const row = { id: nextId("route"), ...create };
        db.routes.push(row);
        return row;
      },
      delete: async ({ where }: Args) => {
        db.routes = db.routes.filter((item) => item.task !== where.task);
      },
      findMany: async () => db.routes.map(routeView),
    },
    aiUsage: {
      updateMany: async ({ where, data }: Args) => {
        const rows = db.usages.filter((row) => matches(row, where));
        rows.forEach((row) => Object.assign(row, data));
        return { count: rows.length };
      },
      count: async ({ where }: Args) =>
        db.usages.filter((row) => matches(row, where)).length,
      aggregate: async ({ where, _sum }: Args) => {
        const field = Object.keys(_sum)[0]!;
        const rows = db.usages.filter(
          (row) =>
            matches(row, where) &&
            row[field] !== null &&
            row[field] !== undefined,
        );
        return {
          _sum: {
            [field]: rows.length
              ? rows.reduce(
                  (sum, row) => sum.add(row[field] as Prisma.Decimal),
                  new Prisma.Decimal(0),
                )
              : null,
          },
        };
      },
      groupBy: async () => [],
      findMany: async () => [],
      create: async ({ data }: Args) => {
        const row = {
          id: nextId("usage"),
          inputTokens: null,
          outputTokens: null,
          cost: null,
          costStatus: "NONE",
          errorCode: null,
          ...data,
        };
        db.usages.push(row);
        return row;
      },
    },
    auditLog: {
      create: async ({ data }: Args) => {
        db.audit.push(data);
        return data;
      },
    },
  };

  client.$transaction = async (fn: (tx: Row) => Promise<unknown>) => fn(client);
  return client;
}

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => createClient(),
}));

const masterKey = randomBytes(32).toString("base64");
const env = { AI_MASTER_KEY: masterKey } as unknown as NodeJS.ProcessEnv;

const config = await import("@/server/ai/ai-config-management");
const { runAiChat } = await import("@/server/ai/ai-gateway");
const { testAiProvider } = await import("@/server/ai/ai-connection-test");
const { getAiAssistantState, getAiSettingsPage, isAiAssistantVisible } =
  await import("@/server/ai/ai-queries");
const { AiError } = await import("@/server/ai/ai-errors");

const admin = {
  userId: "admin",
  sessionId: "session-admin",
  ipAddress: null,
  userAgent: null,
};
const member = {
  userId: "member",
  sessionId: "session-member",
  ipAddress: null,
  userAgent: null,
};
const SECRET = "sk-test-SECRET-1234";

type Reply = { status: number; body: unknown } | Error;

function scriptedTransport(replies: Reply[]) {
  const calls: SecureHttpRequest[] = [];
  const transport: HttpTransport = async (request) => {
    calls.push(request);
    const reply = replies.shift() ?? {
      status: 200,
      body: {
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 100, completion_tokens: 50 },
      },
    };

    if (reply instanceof Error) throw reply;
    return { status: reply.status, body: JSON.stringify(reply.body) };
  };
  return { calls, transport };
}

const settingsInput = (overrides: Row = {}) => ({
  isEnabled: true,
  allowMembers: false,
  monthlyBudget: null,
  budgetCurrency: "CNY",
  perUserMonthlyRequestLimit: null,
  maxConcurrentPerUser: 2,
  ...overrides,
});

const providerInput = (overrides: Row = {}) => ({
  name: "测试服务商",
  baseUrl: "https://api.example.com/v1",
  isLocalEndpoint: false,
  timeoutMs: 30000,
  isEnabled: true,
  apiKey: SECRET,
  ...overrides,
});

const modelInput = (overrides: Row = {}) => ({
  modelId: "test-chat",
  displayName: "测试对话模型",
  supportsVision: false,
  supportsJson: false,
  supportsTools: false,
  inputPricePerMillion: "2",
  outputPricePerMillion: "8",
  priceCurrency: "CNY",
  maxOutputTokens: 1000,
  isEnabled: true,
  ...overrides,
});

async function setUpChat(options: { fallback?: "same" | "other" } = {}) {
  await config.updateAiSettings(admin, settingsInput());
  const provider = await config.createAiProvider(admin, providerInput());
  const primary = await config.createAiModel(admin, provider.id, modelInput());
  let fallbackId: string | null = null;

  if (options.fallback === "same") {
    fallbackId = (
      await config.createAiModel(
        admin,
        provider.id,
        modelInput({ modelId: "test-backup", displayName: "备用" }),
      )
    ).id;
  } else if (options.fallback === "other") {
    const other = await config.createAiProvider(
      admin,
      providerInput({
        name: "另一家",
        baseUrl: "https://other.example.com/v1",
      }),
    );
    fallbackId = (await config.createAiModel(admin, other.id, modelInput())).id;
  }

  await config.setAiRoute(admin, "GENERAL_CHAT", {
    primaryModelId: primary.id,
    fallbackModelId: fallbackId,
    allowCrossProviderFallback: options.fallback === "other",
  });

  return { providerId: provider.id, primaryId: primary.id, fallbackId };
}

beforeEach(() => {
  vi.stubEnv("AI_MASTER_KEY", masterKey);
  vi.stubEnv("AI_LOCAL_ENDPOINT_ALLOWLIST", "127.0.0.1:11434");
  db = {
    users: new Map([
      [
        "admin",
        {
          id: "admin",
          role: "SUPER_ADMIN",
          status: "ACTIVE",
          mustChangePassword: false,
        },
      ],
      [
        "member",
        {
          id: "member",
          role: "MEMBER",
          status: "ACTIVE",
          mustChangePassword: false,
        },
      ],
    ]),
    setting: {
      id: "global",
      isEnabled: false,
      allowMembers: false,
      monthlyBudget: null,
      budgetCurrency: "CNY",
      perUserMonthlyRequestLimit: null,
      maxConcurrentPerUser: 2,
    },
    providers: [],
    models: [],
    routes: [],
    usages: [],
    audit: [],
    seq: 0,
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("AI configuration", () => {
  it("is super-admin only", async () => {
    await expect(
      config.updateAiSettings(member, settingsInput()),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      config.createAiProvider(member, providerInput()),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(db.providers).toHaveLength(0);
  });

  it("encrypts the API key and never writes it to the audit log", async () => {
    const { id } = await config.createAiProvider(admin, providerInput());
    const stored = db.providers[0]!;

    expect(JSON.stringify(stored)).not.toContain(SECRET);
    expect(stored.apiKeyLast4).toBe("1234");
    expect(stored.apiKeyCiphertext).toEqual(expect.any(String));

    await config.updateAiProvider(admin, id, {
      ...providerInput({ timeoutMs: 10000 }),
      apiKeyAction: "replace",
      apiKey: "sk-test-OTHER-9999",
    });
    await config.updateAiProvider(admin, id, {
      ...providerInput({ timeoutMs: 10000 }),
      apiKeyAction: "clear",
    });

    expect(db.providers[0]!.apiKeyCiphertext).toBeNull();
    expect(JSON.stringify(db.audit)).not.toMatch(/SECRET|OTHER|sk-test/);
    expect(db.audit.map((row) => (row.metadata as Row).keyChange)).toEqual([
      "set",
      "replaced",
      "cleared",
    ]);
  });

  it("refuses unsafe base URLs and keys without a master key", async () => {
    for (const baseUrl of [
      "http://api.example.com/v1",
      "https://169.254.169.254/latest",
      "https://10.0.0.2/v1",
    ]) {
      await expect(
        config.createAiProvider(admin, providerInput({ baseUrl })),
      ).rejects.toMatchObject({ code: "UNSAFE_URL" });
    }

    await expect(
      config.createAiProvider(
        admin,
        providerInput({
          baseUrl: "http://127.0.0.1:9999/v1",
          isLocalEndpoint: true,
        }),
      ),
    ).rejects.toMatchObject({ code: "UNSAFE_URL" });
    await expect(
      config.createAiProvider(
        admin,
        providerInput({
          baseUrl: "http://127.0.0.1:11434/v1",
          isLocalEndpoint: true,
          apiKey: null,
        }),
      ),
    ).resolves.toMatchObject({ id: expect.any(String) });

    vi.stubEnv("AI_MASTER_KEY", "");
    await expect(
      config.createAiProvider(admin, providerInput({ name: "无主密钥" })),
    ).rejects.toMatchObject({ code: "MASTER_KEY_MISSING" });
  });

  it("reports no-op saves, duplicates and in-use deletions", async () => {
    await config.updateAiSettings(admin, settingsInput());
    await expect(
      config.updateAiSettings(admin, settingsInput()),
    ).rejects.toMatchObject({
      code: "NO_CHANGES",
    });

    const { providerId, primaryId } = await (async () => {
      const provider = await config.createAiProvider(admin, providerInput());
      const model = await config.createAiModel(
        admin,
        provider.id,
        modelInput(),
      );
      return { providerId: provider.id, primaryId: model.id };
    })();

    await expect(
      config.createAiProvider(admin, providerInput()),
    ).rejects.toMatchObject({
      code: "NAME_TAKEN",
    });
    await config.setAiRoute(admin, "GENERAL_CHAT", {
      primaryModelId: primaryId,
      fallbackModelId: null,
      allowCrossProviderFallback: false,
    });
    await expect(config.deleteAiModel(admin, primaryId)).rejects.toMatchObject({
      code: "IN_USE",
    });
    await expect(
      config.deleteAiProvider(admin, providerId),
    ).rejects.toMatchObject({
      code: "IN_USE",
    });
    await expect(
      config.updateAiModel(admin, primaryId, modelInput()),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
  });

  it("validates routes against capabilities and cross-provider fallback", async () => {
    const provider = await config.createAiProvider(admin, providerInput());
    const other = await config.createAiProvider(
      admin,
      providerInput({
        name: "另一家",
        baseUrl: "https://other.example.com/v1",
      }),
    );
    const text = await config.createAiModel(admin, provider.id, modelInput());
    const elsewhere = await config.createAiModel(admin, other.id, modelInput());

    await expect(
      config.setAiRoute(admin, "VISION_OCR", {
        primaryModelId: text.id,
        fallbackModelId: null,
        allowCrossProviderFallback: false,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ROUTE" });
    await expect(
      config.setAiRoute(admin, "GENERAL_CHAT", {
        primaryModelId: text.id,
        fallbackModelId: elsewhere.id,
        allowCrossProviderFallback: false,
      }),
    ).rejects.toMatchObject({ code: "INVALID_ROUTE" });
    await expect(
      config.setAiRoute(admin, "GENERAL_CHAT", {
        primaryModelId: text.id,
        fallbackModelId: elsewhere.id,
        allowCrossProviderFallback: true,
      }),
    ).resolves.toMatchObject({ id: expect.any(String) });
  });
});

describe("AI gateway", () => {
  it("is off by default and refuses without a master key or permission", async () => {
    const { transport, calls } = scriptedTransport([]);

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { transport, env }),
    ).rejects.toMatchObject({ code: "AI_DISABLED" });

    await setUpChat();
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", {
        transport,
        env: {} as unknown as NodeJS.ProcessEnv,
      }),
    ).rejects.toMatchObject({ code: "MASTER_KEY_MISSING" });
    await expect(
      runAiChat(member, "GENERAL_CHAT", "你好", { transport, env }),
    ).rejects.toMatchObject({ code: "MEMBERS_NOT_ALLOWED" });
    expect(calls).toHaveLength(0);
    expect(db.usages).toHaveLength(0);
  });

  it("runs a chat, redacts identifiers and settles an estimated cost", async () => {
    await setUpChat();
    const { transport, calls } = scriptedTransport([]);
    const result = await runAiChat(
      admin,
      "GENERAL_CHAT",
      "车牌京A12345 的保养周期？",
      { transport, env },
    );

    expect(result).toMatchObject({
      text: "ok",
      usedFallback: false,
      inputTokens: 100,
      outputTokens: 50,
      // (100 * 2 + 50 * 8) / 1e6
      cost: "0.000600",
      costStatus: "ESTIMATED",
      currency: "CNY",
      redactedCount: 1,
    });

    const sent = JSON.parse(calls[0]!.body!);
    expect(JSON.stringify(sent)).not.toContain("京A12345");
    expect(sent.messages[0].role).toBe("system");
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${SECRET}`);
    expect(db.usages).toHaveLength(1);
    expect(db.usages[0]).toMatchObject({
      status: "SUCCEEDED",
      costStatus: "ESTIMATED",
      periodMonth: expect.stringMatching(/^\d{4}-\d{2}$/),
    });
    // Usage rows keep metadata only, never the prompt or the answer.
    expect(JSON.stringify(db.usages)).not.toMatch(/保养周期|"ok"/);
  });

  it("lets members in only when allowed", async () => {
    await setUpChat();
    await config.updateAiSettings(admin, settingsInput({ allowMembers: true }));
    const { transport } = scriptedTransport([]);

    await expect(
      runAiChat(member, "GENERAL_CHAT", "你好", { transport, env }),
    ).resolves.toMatchObject({ text: "ok" });
  });

  it("falls back on retryable errors only, and releases failed reservations", async () => {
    await setUpChat({ fallback: "same" });
    const retry = scriptedTransport([{ status: 503, body: {} }]);

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", {
        transport: retry.transport,
        env,
      }),
    ).resolves.toMatchObject({ usedFallback: true });
    expect(retry.calls.map((call) => JSON.parse(call.body!).model)).toEqual([
      "test-chat",
      "test-backup",
    ]);
    expect(
      db.usages.map((row) => [
        row.status,
        row.errorCode ?? null,
        row.isFallback,
      ]),
    ).toEqual([
      ["FAILED", "SERVER_ERROR", false],
      ["SUCCEEDED", null, true],
    ]);
    expect((db.usages[0]!.cost as Prisma.Decimal).toString()).toBe("0");

    const auth = scriptedTransport([{ status: 401, body: {} }]);
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", {
        transport: auth.transport,
        env,
      }),
    ).rejects.toMatchObject({ code: "PROVIDER_FAILED" });
    expect(auth.calls).toHaveLength(1);
  });

  it("uses a cross-provider fallback only when the route allows it", async () => {
    await setUpChat({ fallback: "other" });
    const { transport, calls } = scriptedTransport([{ status: 429, body: {} }]);

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { transport, env }),
    ).resolves.toMatchObject({ usedFallback: true });
    expect(calls.map((call) => call.endpoint.url.hostname)).toEqual([
      "api.example.com",
      "other.example.com",
    ]);
  });

  it("enforces the monthly request limit, concurrency and budget", async () => {
    await setUpChat();
    const { transport } = scriptedTransport([]);

    await config.updateAiSettings(
      admin,
      settingsInput({ perUserMonthlyRequestLimit: 1 }),
    );
    await runAiChat(admin, "GENERAL_CHAT", "一", { transport, env });
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "二", { transport, env }),
    ).rejects.toMatchObject({ code: "USER_QUOTA_EXCEEDED" });

    await config.updateAiSettings(
      admin,
      settingsInput({ maxConcurrentPerUser: 1 }),
    );
    db.usages.push({
      id: "inflight",
      userId: "admin",
      status: "RESERVED",
      periodMonth: db.usages[0]!.periodMonth,
      startedAt: new Date(),
      currency: "CNY",
      reservedCost: new Prisma.Decimal("0.5"),
    });
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "三", { transport, env }),
    ).rejects.toMatchObject({ code: "CONCURRENCY_LIMIT" });

    // A reservation abandoned more than 10 minutes ago is released.
    db.usages.at(-1)!.startedAt = new Date(Date.now() - 11 * 60 * 1000);
    await config.updateAiSettings(
      admin,
      settingsInput({ monthlyBudget: "0.05" }),
    );
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "四", { transport, env }),
    ).resolves.toMatchObject({ text: "ok" });
    expect(db.usages.find((row) => row.id === "inflight")).toMatchObject({
      status: "FAILED",
      errorCode: "STALE",
    });

    // Budget: settled 0.0012 + this request's maximum cost (system prompt
    // and question counted at one token per character, plus 1000 output
    // tokens: ≈0.0087) exceeds 0.009.
    await config.updateAiSettings(
      admin,
      settingsInput({ monthlyBudget: "0.009" }),
    );
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "五", { transport, env }),
    ).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
  });

  it("refuses a budgeted call to a model without a price", async () => {
    const { primaryId } = await setUpChat();
    await config.updateAiModel(
      admin,
      primaryId,
      modelInput({ inputPricePerMillion: null, outputPricePerMillion: null }),
    );
    const { transport, calls } = scriptedTransport([]);

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { transport, env }),
    ).resolves.toMatchObject({ cost: null, costStatus: "UNKNOWN_PRICE" });

    await config.updateAiSettings(
      admin,
      settingsInput({ monthlyBudget: "10" }),
    );
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { transport, env }),
    ).rejects.toMatchObject({ code: "BUDGET_PRICE_UNKNOWN" });
    expect(calls).toHaveLength(1);
  });

  it("reports an unreadable key after the master key changes", async () => {
    await setUpChat();
    const { transport, calls } = scriptedTransport([]);
    const otherEnv = {
      AI_MASTER_KEY: randomBytes(32).toString("base64"),
    } as unknown as NodeJS.ProcessEnv;

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { transport, env: otherEnv }),
    ).rejects.toMatchObject({ code: "API_KEY_UNREADABLE" });
    expect(calls).toHaveLength(0);
  });

  it("returns NO_ROUTE when nothing usable is configured", async () => {
    const { providerId } = await setUpChat();
    await config.updateAiProvider(admin, providerId, {
      ...providerInput({ isEnabled: false }),
      apiKeyAction: "keep",
    });

    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { env }),
    ).rejects.toBeInstanceOf(AiError);
    await expect(
      runAiChat(admin, "GENERAL_CHAT", "你好", { env }),
    ).rejects.toMatchObject({ code: "NO_ROUTE" });
  });
});

describe("AI connection test and read models", () => {
  it("tests a provider without using quota, and reports missing models", async () => {
    const { providerId } = await setUpChat();
    const { transport, calls } = scriptedTransport([
      { status: 200, body: { data: [{ id: "other-model" }] } },
    ]);

    await expect(
      testAiProvider(
        { userId: "admin", sessionId: "session-admin" },
        providerId,
        {
          transport,
          env,
        },
      ),
    ).resolves.toEqual({
      ok: true,
      availableModelCount: 1,
      configuredModels: [{ modelId: "test-chat", listed: false }],
    });
    expect(calls[0]).toMatchObject({ method: "GET", path: "/models" });
    expect(db.usages).toHaveLength(0);

    await expect(
      testAiProvider(
        { userId: "member", sessionId: "session-member" },
        providerId,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("settings page DTO masks keys and never includes key material", async () => {
    await setUpChat();
    const page = await getAiSettingsPage();

    expect(page.providers[0]).toMatchObject({
      apiKeyStatus: "SET",
      apiKeyMasked: "••••1234",
    });
    const serialized = JSON.stringify(page);
    expect(serialized).not.toContain(SECRET);
    expect(serialized).not.toMatch(/apiKeyCiphertext|apiKeyIv|apiKeyAuthTag/);
    expect(
      page.routes.find((route) => route.task === "GENERAL_CHAT")?.route,
    ).toMatchObject({ primaryStatus: "可用", fallbackStatus: null });

    vi.stubEnv("AI_MASTER_KEY", randomBytes(32).toString("base64"));
    expect((await getAiSettingsPage()).providers[0]?.apiKeyStatus).toBe(
      "UNREADABLE",
    );
  });

  it("assistant state explains why AI is unavailable, and never throws for navigation", async () => {
    const viewer = {
      id: "member",
      role: "MEMBER" as const,
      status: "ACTIVE" as const,
      mustChangePassword: false,
    };

    await expect(getAiAssistantState(viewer)).resolves.toMatchObject({
      available: false,
      reason: "DISABLED",
    });
    await setUpChat();
    await expect(getAiAssistantState(viewer)).resolves.toMatchObject({
      available: false,
      reason: "MEMBERS_NOT_ALLOWED",
    });
    await config.updateAiSettings(admin, settingsInput({ allowMembers: true }));
    await expect(getAiAssistantState(viewer)).resolves.toMatchObject({
      available: true,
      reason: null,
    });
    await expect(isAiAssistantVisible(viewer)).resolves.toBe(true);

    db.setting = null;
    await expect(isAiAssistantVisible(viewer)).resolves.toBe(false);
  });
});
