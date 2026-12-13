import { beforeEach, describe, expect, it, vi } from "vitest";

import { computeMaintenancePlan } from "@/lib/maintenance-plan";
import type { MaintenancePlanDto } from "@/lib/maintenance-types";

/**
 * The reminder job and the notification services against an in-memory
 * stand-in for the Prisma calls they make. Plans come from the real engine;
 * loading them is stubbed. Synthetic data only.
 */
type Row = Record<string, unknown>;

const db = {
  users: [] as Row[],
  access: [] as Row[],
  vehicles: [] as Row[],
  reminders: [] as Row[],
  notifications: [] as Row[],
  lease: null as Row | null,
  runs: [] as Row[],
  audit: [] as Row[],
  sessions: [] as Row[],
  seq: 0,
};
const locks: string[] = [];
let plansByVehicle: Record<string, Row[]> = {};
let failVehicle: string | null = null;

const nextId = (prefix: string) => `${prefix}${(db.seq += 1)}`;
const inList = (value: unknown, list?: { in: unknown[] }) =>
  !list || list.in.includes(value);

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "OR") {
      return (condition as Row[]).some((part) => matches(row, part));
    }
    if (condition && typeof condition === "object" && "in" in condition) {
      return inList(row[key], condition as { in: unknown[] });
    }
    return row[key] === condition;
  });
}

const fake = {
  $transaction: async (fn: (tx: unknown) => unknown) => fn(fake),
  $queryRaw: async () => [],
  user: {
    findMany: async ({ where }: { where: { OR: Row[] } }) => {
      const vehicleId = (
        where.OR[1] as { vehicleAccessGrants: { some: { vehicleId: string } } }
      ).vehicleAccessGrants.some.vehicleId;
      return db.users
        .filter(
          (user) =>
            user.status === "ACTIVE" &&
            (user.role === "SUPER_ADMIN" ||
              db.access.some(
                (grant) =>
                  grant.userId === user.id && grant.vehicleId === vehicleId,
              )),
        )
        .map((user) => ({ id: user.id }))
        .sort((left, right) => String(left.id).localeCompare(String(right.id)));
    },
    findUnique: async ({ where }: { where: { id: string } }) =>
      db.users.find((user) => user.id === where.id) ?? null,
  },
  session: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      db.sessions.find((session) => session.id === where.id) ?? null,
  },
  vehicle: {
    findUnique: async ({ where }: { where: { id: string } }) =>
      db.vehicles.find((vehicle) => vehicle.id === where.id) ?? null,
    findMany: async () =>
      db.vehicles
        .filter((vehicle) => vehicle.status === "ACTIVE")
        .map(({ id, name }) => ({ id, name })),
  },
  maintenanceReminder: {
    findMany: async ({ where }: { where: Row }) =>
      db.reminders
        .filter((row) => matches(row, where))
        .map(({ id, dedupeKey, status }) => ({ id, dedupeKey, status })),
    findUnique: async ({ where }: { where: { dedupeKey: string } }) =>
      db.reminders.find((row) => row.dedupeKey === where.dedupeKey) ?? null,
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const rows = db.reminders.filter((row) => matches(row, where));
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    },
    update: async ({ where, data }: { where: { id: string }; data: Row }) => {
      const row = db.reminders.find((item) => item.id === where.id)!;
      if (row.status !== "PENDING") throw new Error("trigger: immutable");
      Object.assign(row, data);
      return row;
    },
    createMany: async ({ data }: { data: Row[] }) => {
      let count = 0;
      for (const row of data) {
        if (db.reminders.some((item) => item.dedupeKey === row.dedupeKey)) {
          continue;
        }
        db.reminders.push({ id: nextId("rem"), status: "PENDING", ...row });
        count += 1;
      }
      return { count };
    },
  },
  notification: {
    createMany: async ({ data }: { data: Row[] }) => {
      let count = 0;
      for (const row of data) {
        if (
          db.notifications.some(
            (item) =>
              item.reminderId === row.reminderId && item.userId === row.userId,
          )
        ) {
          continue;
        }
        db.notifications.push({ id: nextId("n"), readAt: null, ...row });
        count += 1;
      }
      return { count };
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      const rows = db.notifications.filter((row) => matches(row, where));
      rows.forEach((row) => Object.assign(row, data));
      return { count: rows.length };
    },
  },
  jobLease: {
    findUnique: async () => db.lease,
    upsert: async ({ create, update }: { create: Row; update: Row }) => {
      db.lease = db.lease ? { ...db.lease, ...update } : { ...create };
      return db.lease;
    },
    updateMany: async ({ where, data }: { where: Row; data: Row }) => {
      if (db.lease && db.lease.holder === where.holder) {
        Object.assign(db.lease, data);
        return { count: 1 };
      }
      return { count: 0 };
    },
  },
  jobRun: {
    create: async ({ data }: { data: Row }) => {
      const run = { id: nextId("run"), status: "RUNNING", ...data };
      db.runs.push(run);
      return { id: run.id };
    },
    update: async ({ where, data }: { where: { id: string }; data: Row }) => {
      const run = db.runs.find((item) => item.id === where.id)!;
      Object.assign(run, data);
      return run;
    },
  },
  // M12: the job also reads warranties and packages (none here).
  warrantyPolicy: { findMany: async () => [] },
  servicePackage: { findMany: async () => [] },
  expiryReminder: { findMany: async () => [] },
  auditLog: {
    create: async ({ data }: { data: Row }) => {
      db.audit.push(data);
      return data;
    },
  },
};

vi.mock("@/server/db/prisma", () => ({ getPrismaClient: () => fake }));
vi.mock("@/server/db/row-locks", () => ({
  lockUserRows: async (_client: unknown, ids: string[]) => {
    locks.push(...[...ids].sort().map((id) => `user:${id}`));
  },
  lockUserRow: async (_client: unknown, id: string) => {
    locks.push(`user:${id}`);
  },
  lockSessionRow: async (_client: unknown, id: string) => {
    locks.push(`session:${id}`);
  },
  lockVehicleRow: async (_client: unknown, id: string) => {
    if (id === failVehicle) throw new Error("deadlock");
    locks.push(`vehicle:${id}`);
  },
}));
vi.mock("@/server/maintenance/maintenance-plans", () => ({
  loadVehiclePlans: async (_client: unknown, vehicleId: string) => ({
    plans: plansByVehicle[vehicleId] ?? [],
  }),
}));

const job = await import("@/server/reminders/reminder-job");
const management = await import("@/server/reminders/reminder-management");
const { KnowledgeError } = await import("@/server/knowledge/knowledge-errors");

function brakePlan(
  today: string,
  performedOn = "2026-12-12",
): MaintenancePlanDto {
  return computeMaintenancePlan({
    rule: {
      itemName: "制动液",
      action: "REPLACE",
      kind: "INTERVAL",
      firstIntervalKm: null,
      firstIntervalMonths: null,
      intervalKm: null,
      intervalMonths: 24,
      isActive: true,
    },
    events: [
      {
        id: "e1",
        kind: "REPLACE",
        performedOn,
        datePrecision: "DAY",
        odometerKm: null,
        createdAt: `${performedOn}T00:00:00.000Z`,
      },
    ],
    cbsReadings: [],
    odometer: { currentKm: null, hasConflict: false, resetDates: [] },
    today,
  });
}

function setPlan(vehicleId: string, today: string, performedOn?: string) {
  plansByVehicle[vehicleId] = [
    {
      ruleId: `rule${vehicleId}`,
      itemName: "制动液",
      reminderDays: "90,30,7,0",
      reminderKm: "1000,0",
      plan: brakePlan(today, performedOn),
    },
  ];
}

const at = (date: string) => () => new Date(`${date}T02:00:00.000Z`);

beforeEach(() => {
  db.users = [
    { id: "uadmin", role: "SUPER_ADMIN", status: "ACTIVE" },
    { id: "umember", role: "MEMBER", status: "ACTIVE" },
    { id: "uother", role: "MEMBER", status: "ACTIVE" },
    { id: "uoff", role: "MEMBER", status: "DISABLED" },
  ];
  db.access = [
    { userId: "umember", vehicleId: "va" },
    { userId: "uoff", vehicleId: "va" },
    { userId: "uother", vehicleId: "vb" },
  ];
  db.vehicles = [
    { id: "va", name: "测试车 A", status: "ACTIVE" },
    { id: "vb", name: "测试车 B", status: "ACTIVE" },
  ];
  db.reminders = [];
  db.notifications = [];
  db.lease = { name: "maintenance-reminders", holder: null, leaseUntil: null };
  db.runs = [];
  db.audit = [];
  db.sessions = [
    {
      id: "sadmin",
      userId: "uadmin",
      revokedAt: null,
      expiresAt: new Date("2999-01-01"),
    },
    {
      id: "smember",
      userId: "umember",
      revokedAt: null,
      expiresAt: new Date("2999-01-01"),
    },
  ];
  db.users.forEach((user) => (user.mustChangePassword = false));
  locks.length = 0;
  plansByVehicle = {};
  failVehicle = null;
});

describe("reminder job", () => {
  it("sends each threshold once, to current active recipients only", async () => {
    setPlan("va", "2028-09-13");
    const first = await job.runReminderJob({
      trigger: "SCHEDULED",
      now: at("2028-09-13"),
    });
    const again = await job.runReminderJob({
      trigger: "SCHEDULED",
      now: at("2028-09-13"),
    });

    expect(first).toMatchObject({
      status: "SUCCEEDED",
      vehicleCount: 2,
      counts: { created: 4, sent: 1, notifications: 2 },
    });
    expect(again).toMatchObject({ counts: { created: 0, sent: 0 } });
    expect(
      db.notifications.map((row) => [row.userId, row.title]).sort(),
    ).toEqual([
      ["uadmin", "测试车 A · 制动液：还有 90 天到期"],
      ["umember", "测试车 A · 制动液：还有 90 天到期"],
    ]);
    // Users are locked before the vehicle (project lock order).
    expect(locks.slice(0, 3)).toEqual([
      "user:uadmin",
      "user:umember",
      "vehicle:va",
    ]);
    expect(db.runs.map((run) => run.status)).toEqual([
      "SUCCEEDED",
      "SUCCEEDED",
    ]);
    expect(db.lease).toMatchObject({ holder: null, leaseUntil: null });
  });

  it("a revoked grant stops later reminders for that user", async () => {
    setPlan("va", "2028-09-13");
    await job.runReminderJob({ trigger: "SCHEDULED", now: at("2028-09-13") });
    db.access = db.access.filter((grant) => grant.userId !== "umember");
    setPlan("va", "2028-11-12");
    await job.runReminderJob({ trigger: "SCHEDULED", now: at("2028-11-12") });

    expect(
      db.notifications
        .filter((row) => row.userId === "umember")
        .map((row) => row.title),
    ).toEqual(["测试车 A · 制动液：还有 90 天到期"]);
    expect(
      db.notifications.filter((row) => row.userId === "uadmin"),
    ).toHaveLength(2);
  });

  it("a correction cancels pending reminders before anything is sent", async () => {
    setPlan("va", "2028-09-13");
    await job.runReminderJob({ trigger: "SCHEDULED", now: at("2028-09-13") });
    setPlan("va", "2028-09-20", "2027-06-01");
    const result = await job.runReminderJob({
      trigger: "SCHEDULED",
      now: at("2028-09-20"),
    });

    expect(result).toMatchObject({ counts: { cancelled: 3, sent: 0 } });
    const statuses = Object.fromEntries(
      db.reminders.map((row) => [row.dedupeKey, row.status]),
    );
    expect(statuses["ruleva:D:2028-12-12:90"]).toBe("SENT");
    expect(statuses["ruleva:D:2028-12-12:30"]).toBe("CANCELLED");
    expect(statuses["ruleva:D:2029-06-01:90"]).toBe("PENDING");
  });

  it("one failing vehicle does not stop the others and is reported", async () => {
    setPlan("va", "2028-09-13");
    setPlan("vb", "2028-09-13");
    failVehicle = "va";
    const result = await job.runReminderJob({
      trigger: "SCHEDULED",
      now: at("2028-09-13"),
    });

    expect(result).toMatchObject({
      status: "PARTIAL",
      failedVehicles: 1,
      counts: { sent: 1 },
    });
    expect(db.notifications.map((row) => row.userId).sort()).toEqual([
      "uadmin",
      "uother",
    ]);
  });

  it("does not run while another holder has the lease", async () => {
    db.lease = {
      name: "maintenance-reminders",
      holder: "someone-else",
      leaseUntil: new Date("2028-09-13T02:05:00.000Z"),
    };
    expect(
      await job.runReminderJob({ trigger: "SCHEDULED", now: at("2028-09-13") }),
    ).toEqual({ status: "BUSY" });
    expect(db.runs).toHaveLength(0);

    // An expired lease (crashed runner) is taken over.
    db.lease.leaseUntil = new Date("2028-09-13T01:00:00.000Z");
    expect(
      await job.runReminderJob({ trigger: "SCHEDULED", now: at("2028-09-13") }),
    ).toMatchObject({ status: "SUCCEEDED" });
  });

  it("archived vehicles are not processed", async () => {
    db.vehicles[0]!.status = "ARCHIVED";
    setPlan("va", "2028-09-13");
    const result = await job.runReminderJob({
      trigger: "SCHEDULED",
      now: at("2028-09-13"),
    });
    expect(result).toMatchObject({ vehicleCount: 1, counts: { created: 0 } });
  });
});

describe("notification services", () => {
  const ctx = (userId: string, sessionId: string) => ({
    userId,
    sessionId,
    ipAddress: "127.0.0.1",
    userAgent: null,
  });

  it("marks only the actor's own notifications", async () => {
    db.notifications = [
      { id: "n1", userId: "umember", readAt: null },
      { id: "n2", userId: "umember", readAt: null },
      { id: "n3", userId: "uadmin", readAt: null },
    ];
    const now = new Date("2028-09-14T00:00:00.000Z");

    expect(
      await management.markNotificationsRead(
        ctx("umember", "smember"),
        { ids: ["n1", "n3"] },
        now,
      ),
    ).toEqual({ updated: 1 });
    expect(
      await management.markNotificationsRead(
        ctx("umember", "smember"),
        { ids: null },
        now,
      ),
    ).toEqual({ updated: 1 });
    expect(db.notifications.find((row) => row.id === "n3")!.readAt).toBeNull();
  });

  it("only an active super admin can run the job; the run is audited", async () => {
    await expect(
      management.triggerReminderJob(ctx("umember", "smember")),
    ).rejects.toBeInstanceOf(KnowledgeError);
    expect(db.runs).toHaveLength(0);

    setPlan("va", "2026-12-12");
    const result = await management.triggerReminderJob(ctx("uadmin", "sadmin"));

    expect(result).toMatchObject({ status: "SUCCEEDED" });
    expect(db.runs[0]).toMatchObject({
      trigger: "MANUAL",
      triggeredByUserId: "uadmin",
    });
    expect(db.audit).toEqual([
      expect.objectContaining({
        action: "REMINDER_JOB_TRIGGERED",
        actorUserId: "uadmin",
        targetType: "JobRun",
      }),
    ]);
  });
});
