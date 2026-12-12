import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Business rules of the maintenance services against an in-memory stand-in
 * for the Prisma calls they make. The session/user/vehicle/ACL lock is the
 * knowledge base's (tested in M4 and end to end); here it is a spy so we can
 * check the options each service asks for. Synthetic data only.
 */
type Row = Record<string, unknown>;

const db = {
  drafts: [] as Row[],
  rules: [] as Row[],
  ruleVersions: [] as Row[],
  events: [] as Row[],
  eventVersions: [] as Row[],
  readings: [] as Row[],
  serviceRecords: [] as Row[],
  audit: [] as Row[],
  seq: 0,
};

const decimal = (value: string) => ({ toString: () => value });
const nextId = (prefix: string) => `${prefix}${(db.seq += 1)}`;
const latest = (rows: Row[], key: string, id: string) =>
  rows
    .filter((row) => row[key] === id)
    .sort(
      (left, right) =>
        (right.versionNumber as number) - (left.versionNumber as number),
    );

const fake = {
  ruleDraft: {
    findUnique: async ({ where }: { where: { id: string } }) => {
      const draft = db.drafts.find((row) => row.id === where.id);
      if (!draft) return null;
      const rule = db.rules.find((row) => row.ruleDraftId === draft.id);
      return { ...draft, maintenanceRule: rule ? { id: rule.id } : null };
    },
  },
  maintenanceRule: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      db.rules.find((row) => row.id === where.id) ?? null,
    findMany: async ({ where }: { where: { vehicleId: string } }) =>
      db.rules
        .filter((row) => row.vehicleId === where.vehicleId)
        .map((row) => ({
          id: row.id,
          versions: latest(db.ruleVersions, "ruleId", row.id as string).slice(
            0,
            1,
          ),
        })),
    create: async ({ data }: { data: Row & { versions: { create: Row } } }) => {
      const { versions, ...rest } = data;
      const id = nextId("rule");
      db.rules.push({ id, ...rest });
      db.ruleVersions.push({
        id: nextId("rv"),
        ruleId: id,
        ...versions.create,
      });
      return { id };
    },
  },
  maintenanceRuleVersion: {
    findFirst: async ({ where }: { where: { ruleId: string } }) =>
      latest(db.ruleVersions, "ruleId", where.ruleId)[0] ?? null,
    create: async ({ data }: { data: Row }) => {
      db.ruleVersions.push({ id: nextId("rv"), ...data });
      return data;
    },
  },
  maintenanceEvent: {
    findUnique: async ({ where }: { where: { id: string } }) => {
      const event = db.events.find((row) => row.id === where.id);
      return event
        ? {
            ...event,
            versions: latest(
              db.eventVersions,
              "eventId",
              event.id as string,
            ).slice(0, 1),
          }
        : null;
    },
    findMany: async ({ where }: { where: { vehicleId: string } }) =>
      db.events
        .filter((row) => row.vehicleId === where.vehicleId)
        .map((row) => ({
          ruleId: row.ruleId,
          versions: latest(db.eventVersions, "eventId", row.id as string).slice(
            0,
            1,
          ),
        })),
    create: async ({ data }: { data: Row & { versions: { create: Row } } }) => {
      const { versions, ...rest } = data;
      const id = nextId("event");
      db.events.push({ id, ...rest });
      db.eventVersions.push({
        id: nextId("ev"),
        eventId: id,
        ...versions.create,
      });
      return { id };
    },
  },
  maintenanceEventVersion: {
    create: async ({ data }: { data: Row }) => {
      db.eventVersions.push({ id: nextId("ev"), ...data });
      return data;
    },
  },
  maintenanceCbsReading: {
    create: async ({ data }: { data: Row }) => {
      const id = nextId("cbs");
      db.readings.push({ id, ...data });
      return { id };
    },
  },
  serviceRecord: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      db.serviceRecords.find((row) => row.id === where.id) ?? null,
  },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      db.audit.push(data);
      return data;
    },
  },
  $transaction: async <T>(callback: (transaction: unknown) => Promise<T>) =>
    callback(fake),
};

const lockKnowledge = vi.fn();

vi.mock("@/server/db/prisma", () => ({ getPrismaClient: () => fake }));
vi.mock("@/server/knowledge/knowledge-actor", () => ({
  lockKnowledgeActor: (...args: unknown[]) => lockKnowledge(...args),
}));

const { KnowledgeError } = await import("@/server/knowledge/knowledge-errors");
const { MaintenanceError } =
  await import("@/server/maintenance/maintenance-errors");
const management = await import("@/server/maintenance/maintenance-management");
const validation = await import("@/server/maintenance/maintenance-validation");

const actor = {
  userId: "admin1",
  sessionId: "s1",
  ipAddress: "127.0.0.1",
  userAgent: null,
};

const ruleFields = (overrides: Record<string, unknown> = {}) =>
  validation.ruleFieldsSchema.parse({
    itemName: "制动液",
    action: "REPLACE",
    kind: "INTERVAL",
    category: "MANUFACTURER",
    intervalMonths: 24,
    ...overrides,
  });

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toSatisfy(
    (error: unknown) =>
      error instanceof MaintenanceError && error.code === code,
  );
}

async function makeRule(
  overrides: Record<string, unknown> = {},
  vehicleId = "v1",
) {
  const { ruleId } = await management.createMaintenanceRule(actor, vehicleId, {
    fields: ruleFields(overrides),
    ruleDraftId: null,
  });
  return ruleId;
}

const eventInput = (ruleId: string, overrides: Record<string, unknown> = {}) =>
  validation.createEventSchema.parse({
    ruleId,
    kind: "REPLACE",
    datePrecision: "DAY",
    performedOn: "2026-12-12",
    odometerKm: "12000",
    ...overrides,
  });

beforeEach(() => {
  for (const key of [
    "drafts",
    "rules",
    "ruleVersions",
    "events",
    "eventVersions",
    "readings",
    "serviceRecords",
    "audit",
  ] as const) {
    db[key] = [];
  }
  lockKnowledge.mockReset();
  lockKnowledge.mockResolvedValue({});
});

describe("M5 maintenance services", () => {
  it("uses the shared lock, admin-only for rules and members for records", async () => {
    const ruleId = await makeRule();
    await management.createMaintenanceEvent(actor, "v1", eventInput(ruleId));

    expect(lockKnowledge.mock.calls[0]?.[2]).toBe("v1");
    expect(lockKnowledge.mock.calls[0]?.[3]).toEqual({
      adminOnly: true,
      requireActiveVehicle: true,
    });
    expect(lockKnowledge.mock.calls[1]?.[3]).toEqual({
      adminOnly: false,
      requireActiveVehicle: true,
    });

    lockKnowledge.mockRejectedValueOnce(new KnowledgeError("VEHICLE_ARCHIVED"));
    await expectCode(
      management.createMaintenanceEvent(actor, "v1", eventInput(ruleId)),
      "VEHICLE_ARCHIVED",
    );
    lockKnowledge.mockRejectedValueOnce(
      new KnowledgeError("VEHICLE_NOT_FOUND"),
    );
    await expectCode(makeRule(), "VEHICLE_NOT_FOUND");
    expect(db.events).toHaveLength(1);
  });

  it("only turns a confirmed draft of the same vehicle into a rule, once", async () => {
    db.drafts.push(
      { id: "pending", vehicleId: "v1", status: "PENDING_REVIEW" },
      { id: "other", vehicleId: "v2", status: "CONFIRMED" },
      { id: "ok", vehicleId: "v1", status: "CONFIRMED" },
    );
    const create = (ruleDraftId: string) =>
      management.createMaintenanceRule(actor, "v1", {
        fields: ruleFields(),
        ruleDraftId,
      });

    await expectCode(create("pending"), "DRAFT_NOT_USABLE");
    await expectCode(create("other"), "DRAFT_NOT_USABLE");
    await expectCode(create("missing"), "DRAFT_NOT_USABLE");
    await create("ok");
    await expectCode(create("ok"), "DRAFT_ALREADY_USED");

    expect(db.rules).toHaveLength(1);
    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({
      action: "MAINTENANCE_RULE_CHANGED",
      metadata: {
        vehicleId: "v1",
        versionNumber: 1,
        kind: "INTERVAL",
        category: "MANUFACTURER",
        fromRuleDraft: true,
      },
    });
  });

  it("appends a rule version only when something changed", async () => {
    const ruleId = await makeRule({ notes: "厂家手册" });

    await expectCode(
      management.updateMaintenanceRule(actor, ruleId, {
        fields: ruleFields({ notes: "厂家手册" }),
        isActive: true,
        changeReason: "核对",
      }),
      "NO_CHANGES",
    );
    const result = await management.updateMaintenanceRule(actor, ruleId, {
      fields: ruleFields({ notes: "厂家手册", intervalMonths: 36 }),
      isActive: false,
      changeReason: "按新版手册",
    });

    expect(result.versionNumber).toBe(2);
    expect(db.ruleVersions.map((row) => row.versionNumber)).toEqual([1, 2]);
    expect(db.audit.at(-1)).toMatchObject({
      metadata: { changedFields: ["intervalMonths", "isActive"] },
    });
    expect(JSON.stringify(db.audit)).not.toContain("厂家手册");
    await expectCode(
      management.updateMaintenanceRule(actor, "nope", {
        fields: ruleFields(),
        isActive: true,
        changeReason: "x",
      }),
      "NOT_FOUND",
    );
  });

  it("checks rule, kind and linked service record when recording", async () => {
    const ruleId = await makeRule();
    const otherVehicleRule = await makeRule({}, "v2");
    db.serviceRecords.push(
      { id: "srmine", vehicleId: "v1" },
      { id: "srother", vehicleId: "v2" },
    );

    await expectCode(
      management.createMaintenanceEvent(
        actor,
        "v1",
        eventInput(otherVehicleRule),
      ),
      "NOT_FOUND",
    );
    await expectCode(
      management.createMaintenanceEvent(
        actor,
        "v1",
        eventInput(ruleId, { kind: "INSPECT" }),
      ),
      "RULE_KIND_MISMATCH",
    );
    await expectCode(
      management.createMaintenanceEvent(
        actor,
        "v1",
        eventInput(ruleId, { serviceRecordId: "srother" }),
      ),
      "SERVICE_RECORD_NOT_USABLE",
    );

    await management.createMaintenanceEvent(
      actor,
      "v1",
      eventInput(ruleId, { serviceRecordId: "srmine", notes: "私密备注" }),
    );
    await management.createMaintenanceEvent(
      actor,
      "v1",
      eventInput(ruleId, {
        kind: "BASELINE",
        datePrecision: "MONTH",
        performedOn: "2024-05",
      }),
    );
    expect(
      db.eventVersions.map((row) => (row.performedOn as Date).toISOString()),
    ).toEqual(["2026-12-12T00:00:00.000Z", "2024-05-01T00:00:00.000Z"]);
    expect(JSON.stringify(db.audit)).not.toContain("私密备注");

    await management.updateMaintenanceRule(actor, ruleId, {
      fields: ruleFields(),
      isActive: false,
      changeReason: "停用",
    });
    await expectCode(
      management.createMaintenanceEvent(actor, "v1", eventInput(ruleId)),
      "RULE_INACTIVE",
    );
  });

  it("corrects and voids events as new versions", async () => {
    const ruleId = await makeRule();
    const { eventId } = await management.createMaintenanceEvent(
      actor,
      "v1",
      eventInput(ruleId),
    );
    db.eventVersions[0]!.odometerKm = decimal("12000.0");
    db.eventVersions[0]!.notes = null;
    db.eventVersions[0]!.isVoided = false;
    const correction = (overrides: Record<string, unknown>) =>
      validation.correctEventSchema.parse({
        kind: "REPLACE",
        datePrecision: "DAY",
        performedOn: "2026-12-12",
        odometerKm: "12000",
        isVoided: false,
        correctionReason: "核对",
        ...overrides,
      });

    await expectCode(
      management.correctMaintenanceEvent(actor, eventId, correction({})),
      "NO_CHANGES",
    );
    const result = await management.correctMaintenanceEvent(
      actor,
      eventId,
      correction({ isVoided: true }),
    );

    expect(result.versionNumber).toBe(2);
    expect(db.eventVersions.at(-1)).toMatchObject({
      isVoided: true,
      correctionReason: "核对",
      versionNumber: 2,
    });
    expect(db.audit.at(-1)).toMatchObject({
      action: "MAINTENANCE_EVENT_CORRECTED",
      metadata: { changedFields: ["isVoided"] },
    });
    expect(lockKnowledge.mock.calls.at(-1)?.[3]).toEqual({
      adminOnly: true,
      requireActiveVehicle: true,
    });
    await expectCode(
      management.correctMaintenanceEvent(actor, "nope", correction({})),
      "NOT_FOUND",
    );
  });

  it("accepts CBS readings only for CBS rules", async () => {
    const interval = await makeRule();
    const cbs = await makeRule({
      kind: "CBS",
      intervalMonths: null,
      itemName: "机油 CBS",
    });
    const reading = (ruleId: string) =>
      validation.createCbsReadingSchema.parse({
        ruleId,
        observedOn: "2026-12-12",
        remainingKm: 3000,
        odometerKm: "20000",
      });

    await expectCode(
      management.createMaintenanceCbsReading(actor, "v1", reading(interval)),
      "RULE_KIND_MISMATCH",
    );
    await management.createMaintenanceCbsReading(actor, "v1", reading(cbs));
    expect(db.readings).toHaveLength(1);
    expect(db.audit.at(-1)).toMatchObject({
      action: "MAINTENANCE_CBS_RECORDED",
    });
  });

  it("re-validates the CSV on import, refuses any error and skips duplicates", async () => {
    const brake = await makeRule();
    await makeRule({ itemName: "机油", intervalMonths: 12 });
    await management.createMaintenanceEvent(
      actor,
      "v1",
      eventInput(brake, { performedOn: "2026-01-01", odometerKm: null }),
    );
    db.eventVersions[0]!.isVoided = false;
    db.eventVersions[0]!.odometerKm = null;
    const auditBefore = db.audit.length;

    await expectCode(
      management.importMaintenanceEvents(
        actor,
        "v1",
        "制动液,检查,2024-01-01,,",
      ),
      "IMPORT_INVALID",
    );
    await expectCode(
      management.importMaintenanceEvents(
        actor,
        "v1",
        "未知,更换,2024-01-01,,\n机油,更换,2024-01-01,,",
      ),
      "IMPORT_INVALID",
    );
    await expectCode(
      management.importMaintenanceEvents(
        actor,
        "v1",
        "制动液,更换,2026-01-01,,",
      ),
      "IMPORT_EMPTY",
    );
    expect(db.events).toHaveLength(1);
    expect(db.audit).toHaveLength(auditBefore);

    const preview = await management.previewMaintenanceImport(
      actor,
      "v1",
      "制动液,检查,2024-01-01,,",
    );
    expect(preview.rows[0]?.errors).toContain("该规则不接受这个类型");

    const result = await management.importMaintenanceEvents(
      actor,
      "v1",
      "项目,类型,日期,里程,备注\n制动液,更换,2026-01-01,,\n机油,更换,2025-06,8000,\n机油,起算点,2024,,",
    );
    expect(result).toEqual({ imported: 2, skippedDuplicates: 1 });
    expect(db.events).toHaveLength(3);
    expect(db.audit.at(-1)).toMatchObject({
      action: "MAINTENANCE_EVENTS_IMPORTED",
      targetType: "Vehicle",
      metadata: { imported: 2, skippedDuplicates: 1 },
    });
    expect(lockKnowledge.mock.calls.at(-1)?.[3]).toEqual({
      adminOnly: true,
      requireActiveVehicle: true,
    });
  });
});
