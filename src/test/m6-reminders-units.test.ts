import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { addDays, type BusinessDate } from "@/lib/business-date";
import {
  computeMaintenancePlan,
  type PlanEventInput,
  type PlanOdometerInput,
  type PlanRuleInput,
} from "@/lib/maintenance-plan";
import {
  expectedReminders,
  parseOffsets,
  planReminderSync,
  reminderIsDue,
  reminderMessage,
  type ExpectedReminder,
  type ReminderStatusName,
  type StoredReminder,
} from "@/lib/maintenance-reminders";
import type { MaintenancePlanDto } from "@/lib/maintenance-types";
import { ruleFieldsSchema } from "@/server/maintenance/maintenance-validation";
import {
  markReadSchema,
  parseIntervalSeconds,
} from "@/server/reminders/reminder-validation";

/** Synthetic data only: no real vehicles, plates or people. */

function readSource(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const NO_ODOMETER: PlanOdometerInput = {
  currentKm: null,
  hasConflict: false,
  resetDates: [],
};

const brakeFluid: PlanRuleInput = {
  itemName: "制动液",
  action: "REPLACE",
  kind: "INTERVAL",
  firstIntervalKm: null,
  firstIntervalMonths: null,
  intervalKm: null,
  intervalMonths: 24,
  isActive: true,
};

function event(
  id: string,
  performedOn: BusinessDate,
  kind: PlanEventInput["kind"] = "REPLACE",
  odometerKm: string | null = null,
): PlanEventInput {
  return {
    id,
    kind,
    performedOn,
    datePrecision: "DAY",
    odometerKm,
    createdAt: `${performedOn}T08:00:00.000Z`,
  };
}

function planFor(
  today: BusinessDate,
  events: PlanEventInput[],
  rule: PlanRuleInput = brakeFluid,
  odometer: PlanOdometerInput = NO_ODOMETER,
): MaintenancePlanDto {
  return computeMaintenancePlan({
    rule,
    events,
    cbsReadings: [],
    odometer,
    today,
  });
}

function reminders(
  plan: MaintenancePlanDto,
  days = "90,30,7,0",
  km = "1000,0",
) {
  return expectedReminders({
    ruleId: "rulebrake",
    reminderDays: days,
    reminderKm: km,
    plan,
  });
}

/**
 * Applies one run's sync plan to an in-memory store, exactly as the job
 * does, and returns the keys sent in that run.
 */
function simulateRun(
  store: Map<string, StoredReminder>,
  plan: MaintenancePlanDto,
  today: BusinessDate,
): string[] {
  const expected = reminders(plan);
  const sync = planReminderSync({
    expected,
    stored: [...store.values()],
    isDue: (item) => reminderIsDue(item, today, plan.kmRemaining),
  });
  const set = (key: string, status: ReminderStatusName) => {
    const row = store.get(key)!;
    store.set(key, { ...row, status });
  };
  const byId = (id: string) =>
    [...store.values()].find((row) => row.id === id)!.dedupeKey;

  sync.cancel.forEach((id) => set(byId(id), "CANCELLED"));
  sync.restore.forEach((id) => set(byId(id), "PENDING"));
  for (const item of sync.create) {
    store.set(item.dedupeKey, {
      id: `id-${item.dedupeKey}`,
      dedupeKey: item.dedupeKey,
      status: "PENDING",
    });
  }
  sync.skip.forEach((key) => set(key, "SKIPPED"));
  sync.send.forEach((key) => set(key, "SENT"));
  return sync.send;
}

describe("business date helpers for reminders", () => {
  it("adds and subtracts days across months and leap years", () => {
    expect(addDays("2028-12-12", -90)).toBe("2028-09-13");
    expect(addDays("2028-12-12", -30)).toBe("2028-11-12");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(() => addDays("2026-12-31", 0.5)).toThrow();
  });
});

describe("reminder offsets", () => {
  it("parses, de-duplicates and sorts largest first", () => {
    expect(parseOffsets("0, 7,30，90 30", 3650)).toEqual({
      ok: true,
      offsets: [90, 30, 7, 0],
    });
    expect(parseOffsets("  ", 3650)).toEqual({ ok: true, offsets: [] });
  });

  it("rejects negatives, decimals, too large values and too many offsets", () => {
    expect(parseOffsets("-1", 3650).ok).toBe(false);
    expect(parseOffsets("1.5", 3650).ok).toBe(false);
    expect(parseOffsets("4000", 3650).ok).toBe(false);
    expect(parseOffsets("1,2,3,4,5,6,7", 3650).ok).toBe(false);
  });

  it("rule validation fills the defaults and normalises the text", () => {
    const base = {
      itemName: "制动液",
      action: "REPLACE",
      kind: "INTERVAL",
      category: "CUSTOM",
      intervalMonths: 24,
    };
    expect(ruleFieldsSchema.parse(base)).toMatchObject({
      reminderDays: "90,30,7,0",
      reminderKm: "1000,0",
    });
    expect(
      ruleFieldsSchema.parse({
        ...base,
        reminderDays: "7, 60 ,0",
        reminderKm: "",
      }),
    ).toMatchObject({ reminderDays: "60,7,0", reminderKm: "" });
    expect(
      ruleFieldsSchema.safeParse({ ...base, reminderDays: "abc" }).success,
    ).toBe(false);
  });
});

describe("expected reminders", () => {
  it("brake fluid: 24 months from 2026-12-12 gives 90/30/7/0-day reminders", () => {
    const plan = planFor("2026-12-12", [event("e1", "2026-12-12")]);

    expect(plan.dueDate).toBe("2028-12-12");
    expect(
      reminders(plan).map((item) => [item.offsetValue, item.scheduledOn]),
    ).toEqual([
      [90, "2028-09-13"],
      [30, "2028-11-12"],
      [7, "2028-12-05"],
      [0, "2028-12-12"],
    ]);
    // No mileage interval: no mileage reminders.
    expect(reminders(plan).every((item) => item.direction === "DATE")).toBe(
      true,
    );
  });

  it("keys are stable for the same plan and change with the due date", () => {
    const first = reminders(planFor("2027-01-01", [event("e1", "2026-12-12")]));
    const again = reminders(planFor("2028-01-01", [event("e1", "2026-12-12")]));
    const corrected = reminders(
      planFor("2027-01-01", [event("e1", "2026-11-30")]),
    );

    expect(again.map((item) => item.dedupeKey)).toEqual(
      first.map((item) => item.dedupeKey),
    );
    expect(first[0]!.dedupeKey).toBe("rulebrake:D:2028-12-12:90");
    expect(corrected[0]!.dedupeKey).toBe("rulebrake:D:2028-11-30:90");
  });

  it("never invents reminders without a basis", () => {
    expect(reminders(planFor("2027-01-01", []))).toEqual([]);
    expect(
      reminders(
        planFor("2027-01-01", [event("e1", "2026-12-12")], {
          ...brakeFluid,
          isActive: false,
        }),
      ),
    ).toEqual([]);
    expect(
      reminders(
        planFor("2027-01-01", [], {
          ...brakeFluid,
          kind: "CONDITION",
          intervalMonths: null,
        }),
      ),
    ).toEqual([]);
  });

  it("an inspection does not reset a replacement rule's reminders", () => {
    const replaced = reminders(
      planFor("2027-06-01", [event("e1", "2026-12-12")]),
    );
    const inspected = reminders(
      planFor("2027-06-01", [
        event("e1", "2026-12-12"),
        event("e2", "2027-05-01", "INSPECT"),
      ]),
    );
    expect(inspected).toEqual(replaced);
  });

  it("mileage reminders only when the mileage direction is trustworthy", () => {
    const oil: PlanRuleInput = {
      ...brakeFluid,
      itemName: "机油",
      intervalMonths: 12,
      intervalKm: 10000,
    };
    const odometer = { currentKm: "19200", hasConflict: false, resetDates: [] };
    const plan = planFor(
      "2027-03-01",
      [event("e1", "2026-12-12", "REPLACE", "10000")],
      oil,
      odometer,
    );
    const mileage = reminders(plan).filter(
      (item) => item.direction === "MILEAGE",
    );

    expect(mileage.map((item) => item.dedupeKey)).toEqual([
      "rulebrake:K:20000:1000",
      "rulebrake:K:20000:0",
    ]);
    expect(reminderIsDue(mileage[0]!, "2027-03-01", plan.kmRemaining)).toBe(
      true,
    );
    expect(reminderIsDue(mileage[1]!, "2027-03-01", plan.kmRemaining)).toBe(
      false,
    );

    const conflict = planFor(
      "2027-03-01",
      [event("e1", "2026-12-12", "REPLACE", "10000")],
      oil,
      { ...odometer, hasConflict: true },
    );
    expect(
      reminders(conflict).filter((item) => item.direction === "MILEAGE"),
    ).toEqual([]);
    expect(reminders(plan, "", "")).toEqual([]);
  });

  it("date reminders are due on their scheduled day, not before", () => {
    const item = {
      direction: "DATE",
      scheduledOn: "2028-09-13",
      offsetValue: 90,
    } as const;
    expect(reminderIsDue(item, "2028-09-12", null)).toBe(false);
    expect(reminderIsDue(item, "2028-09-13", null)).toBe(true);
    expect(reminderIsDue(item, "2028-10-01", null)).toBe(true);
  });
});

describe("reminder sync across runs (brake fluid acceptance case)", () => {
  const events = [event("e1", "2026-12-12")];

  it("sends 90, 30, 7 and 0 days once each, on their days", () => {
    const store = new Map<string, StoredReminder>();
    const sentOn: Record<string, string[]> = {};
    for (const day of [
      "2026-12-12",
      "2028-09-12",
      "2028-09-13",
      "2028-09-13",
      "2028-11-12",
      "2028-12-05",
      "2028-12-11",
      "2028-12-12",
      "2028-12-12",
      "2029-01-01",
    ]) {
      const sent = simulateRun(store, planFor(day, events), day);
      sentOn[day] = [...(sentOn[day] ?? []), ...sent];
    }

    expect(sentOn).toEqual({
      "2026-12-12": [],
      "2028-09-12": [],
      "2028-09-13": ["rulebrake:D:2028-12-12:90"],
      "2028-11-12": ["rulebrake:D:2028-12-12:30"],
      "2028-12-05": ["rulebrake:D:2028-12-12:7"],
      "2028-12-11": [],
      "2028-12-12": ["rulebrake:D:2028-12-12:0"],
      "2029-01-01": [],
    });
    expect([...store.values()].every((row) => row.status === "SENT")).toBe(
      true,
    );
  });

  it("a job that was stopped sends only the closest due reminder", () => {
    const store = new Map<string, StoredReminder>();
    simulateRun(store, planFor("2026-12-12", events), "2026-12-12");
    const sent = simulateRun(
      store,
      planFor("2028-12-01", events),
      "2028-12-01",
    );

    expect(sent).toEqual(["rulebrake:D:2028-12-12:30"]);
    expect(store.get("rulebrake:D:2028-12-12:90")!.status).toBe("SKIPPED");
    expect(store.get("rulebrake:D:2028-12-12:7")!.status).toBe("PENDING");
  });

  it("a replacement starts a new cycle; nothing of the old cycle is sent", () => {
    const store = new Map<string, StoredReminder>();
    simulateRun(store, planFor("2028-09-13", events), "2028-09-13");
    const replaced = [...events, event("e2", "2028-10-01")];
    const sent = simulateRun(
      store,
      planFor("2028-11-12", replaced),
      "2028-11-12",
    );

    expect(sent).toEqual([]);
    expect(store.get("rulebrake:D:2028-12-12:90")!.status).toBe("SENT");
    expect(store.get("rulebrake:D:2028-12-12:30")!.status).toBe("CANCELLED");
    expect(store.get("rulebrake:D:2030-10-01:90")!.status).toBe("PENDING");
  });

  it("a correction cancels unsent reminders, keeps sent ones, and can be undone", () => {
    const store = new Map<string, StoredReminder>();
    simulateRun(store, planFor("2028-09-13", events), "2028-09-13");

    const corrected = [event("e1", "2026-11-30")];
    simulateRun(store, planFor("2028-09-14", corrected), "2028-09-14");

    expect(store.get("rulebrake:D:2028-12-12:90")!.status).toBe("SENT");
    for (const offset of [30, 7, 0]) {
      expect(store.get(`rulebrake:D:2028-12-12:${offset}`)!.status).toBe(
        "CANCELLED",
      );
    }
    // The new due date's 90-day reminder is already due: one notice of the
    // new date goes out.
    expect(store.get("rulebrake:D:2028-11-30:90")!.status).toBe("SENT");

    // Undoing the correction restores the cancelled reminders.
    simulateRun(store, planFor("2028-09-15", events), "2028-09-15");
    expect(store.get("rulebrake:D:2028-12-12:30")!.status).toBe("PENDING");
    expect(store.get("rulebrake:D:2028-11-30:30")!.status).toBe("CANCELLED");
  });

  it("never resends a reminder further out than one already sent", () => {
    const expected: ExpectedReminder[] = reminders(
      planFor("2028-12-06", events),
    );
    const stored: StoredReminder[] = [
      { id: "a", dedupeKey: "rulebrake:D:2028-12-12:7", status: "SENT" },
      { id: "b", dedupeKey: "rulebrake:D:2028-12-12:30", status: "CANCELLED" },
    ];
    const sync = planReminderSync({
      expected,
      stored,
      isDue: (item) => reminderIsDue(item, "2028-12-06", null),
    });

    expect(sync.restore).toEqual(["b"]);
    expect(sync.send).toEqual([]);
    expect(sync.skip.sort()).toEqual([
      "rulebrake:D:2028-12-12:30",
      "rulebrake:D:2028-12-12:90",
    ]);
  });
});

describe("edited thresholds", () => {
  it("a sent closer reminder blocks a new further one after an edit", () => {
    const plan = planFor("2028-11-20", [event("e1", "2026-12-12")]);
    const sync = planReminderSync({
      expected: reminders(plan, "60,7,0"),
      stored: [
        { id: "a", dedupeKey: "rulebrake:D:2028-12-12:30", status: "SENT" },
      ],
      isDue: (item) => reminderIsDue(item, "2028-11-20", null),
    });

    expect(sync.send).toEqual([]);
    expect(sync.skip).toEqual(["rulebrake:D:2028-12-12:60"]);
  });

  it("a closer new threshold is still sent", () => {
    const plan = planFor("2028-12-06", [event("e1", "2026-12-12")]);
    const sync = planReminderSync({
      expected: reminders(plan, "10,0"),
      stored: [
        { id: "a", dedupeKey: "rulebrake:D:2028-12-12:30", status: "SENT" },
      ],
      isDue: (item) => reminderIsDue(item, "2028-12-06", null),
    });

    expect(sync.send).toEqual(["rulebrake:D:2028-12-12:10"]);
  });
});

describe("notification text", () => {
  it("has only the vehicle name, the item and the due values", () => {
    const plan = planFor("2028-09-13", [event("e1", "2026-12-12")]);
    const message = reminderMessage({
      vehicleName: "测试车 A",
      itemName: "制动液",
      direction: "DATE",
      plan,
    });

    expect(message).toEqual({
      title: "测试车 A · 制动液：还有 90 天到期",
      body: "计划日期 2028-12-12",
    });
    expect(
      reminderMessage({
        vehicleName: "测试车 A",
        itemName: "制动液",
        direction: "DATE",
        plan: planFor("2028-12-14", [event("e1", "2026-12-12")]),
      }).title,
    ).toBe("测试车 A · 制动液：已过期 2 天");
  });
});

describe("reminder request validation", () => {
  it("marks all or a bounded list of notifications", () => {
    expect(markReadSchema.parse({})).toEqual({ ids: null });
    expect(markReadSchema.parse({ ids: ["abc123"] })).toEqual({
      ids: ["abc123"],
    });
    expect(markReadSchema.safeParse({ ids: ["../x"] }).success).toBe(false);
    expect(markReadSchema.safeParse({ ids: [] }).success).toBe(false);
  });

  it("the looping command interval is 60 s to 1 day", () => {
    expect(parseIntervalSeconds(undefined)).toBe(900);
    expect(parseIntervalSeconds("60")).toBe(60);
    expect(() => parseIntervalSeconds("59")).toThrow();
    expect(() => parseIntervalSeconds("1e3")).toThrow();
  });
});

describe("M6 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261214090000_maintenance_reminders/migration.sql",
  );

  it("leaves every earlier migration untouched, including M5", () => {
    const expected: Record<string, string> = {
      "20261212230000_knowledge_base":
        "c7662362132f8e1ec1098148d4d729b3cf0711542df2c66f63a234319de7e004",
      "20261213090000_maintenance_rules":
        "5eb05586e7ce69b716e0b97d0ff6639396516777bd616b2e62f2f001609368b4",
    };

    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex"), name).toBe(
        hash,
      );
    }
    expect(
      readdirSync("prisma/migrations").filter((name) => /^\d/.test(name)),
    ).toHaveLength(19); // M7–M14 appended parts_inventory, work_orders, mods_warranty, energy_finance, copilot, notify_channels, obd_import
  });

  it("appends one audit action after the existing 40", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(41);
    expect(actions?.slice(35, 40)).toEqual([
      "MAINTENANCE_RULE_CHANGED",
      "MAINTENANCE_EVENT_CREATED",
      "MAINTENANCE_EVENT_CORRECTED",
      "MAINTENANCE_CBS_RECORDED",
      "MAINTENANCE_EVENTS_IMPORTED",
    ]);
    expect(actions?.[40]).toBe("REMINDER_JOB_TRIGGERED");
  });

  it("only adds tables, two defaulted columns and the lease row", () => {
    expect(migration).not.toMatch(/DROP |RENAME /);
    const altered = [...migration.matchAll(/ALTER TABLE `(\w+)` (\w+)/g)].map(
      (match) => `${match[1]} ${match[2]}`,
    );
    expect(new Set(altered)).toEqual(
      new Set([
        "AuditLog MODIFY",
        "MaintenanceRuleVersion ADD",
        "MaintenanceReminder ADD",
        "Notification ADD",
        "JobRun ADD",
      ]),
    );
    expect(migration).toContain(
      "ADD COLUMN `reminderDays` VARCHAR(40) NOT NULL DEFAULT '90,30,7,0'",
    );
    expect(migration).toContain(
      "ADD COLUMN `reminderKm` VARCHAR(60) NOT NULL DEFAULT '1000,0'",
    );
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(4);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(4);
    expect(migration).toContain(
      "UNIQUE INDEX `MaintenanceReminder_dedupeKey_key`(`dedupeKey`)",
    );
    expect(migration).toContain(
      "UNIQUE INDEX `Notification_reminderId_userId_key`(`reminderId`, `userId`)",
    );
    expect(migration).toContain("VALUES ('maintenance-reminders', NULL, NULL");
  });

  it("protects reminder history, notifications and job runs with triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)]
      .map((match) => match[1])
      .sort();

    expect(triggers).toEqual(
      [
        "JobRun_guard_update",
        "JobRun_prevent_delete",
        "MaintenanceReminder_guard_update",
        "MaintenanceReminder_prevent_delete",
        "Notification_guard_update",
        "Notification_prevent_delete",
      ].sort(),
    );
    expect(migration).toContain(
      "(OLD.`status` = 'SENT' AND NEW.`status` = 'SENT')",
    );
    expect(migration).toContain(
      "OR (OLD.`readAt` IS NOT NULL AND NOT (NEW.`readAt` <=> OLD.`readAt`))",
    );
  });

  it("adds schema lines without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");

    expect(schema).toContain(
      "  upkeepEvents   MaintenanceEvent[]\n  upkeepAlerts   MaintenanceReminder[]\n\n  @@index([status])",
    );
    expect(schema).toContain(
      "  cbsReadings     MaintenanceCbsReading[]\n  reminders       MaintenanceReminder[]\n",
    );
    expect(schema).toContain(
      '  changeReason        String?                 @db.VarChar(500)\n  reminderDays        String                  @default("90,30,7,0") @db.VarChar(40)\n',
    );
  });
});

describe("M6 structure and isolation", () => {
  it("the reminder rules are pure and core modules do not depend on M6", () => {
    const pure = readSource("src/lib/maintenance-reminders.ts");
    expect(pure).not.toMatch(/from "@\/server|prisma|node:/);

    for (const core of [
      "src/lib/maintenance-plan.ts",
      "src/server/maintenance/maintenance-management.ts",
      "src/server/auth/current-user.ts",
    ]) {
      expect(readSource(core), core).not.toContain("server/reminders");
    }
  });

  it("the page, calendar, dashboard and job share one plan loader", () => {
    expect(readSource("src/server/maintenance/maintenance-queries.ts")).toMatch(
      /toPlanEvents\(ruleEvents\)/,
    );
    expect(readSource("src/server/reminders/reminder-queries.ts")).toContain(
      "loadVehiclePlans(",
    );
    expect(readSource("src/server/reminders/reminder-job.ts")).toContain(
      "loadVehiclePlans(",
    );
  });

  it("the job locks users before the vehicle and works per vehicle", () => {
    const job = readSource("src/server/reminders/reminder-job.ts");
    const sync = job.slice(
      job.indexOf("export async function syncVehicleReminders"),
    );

    expect(sync.indexOf("lockUserRows(")).toBeGreaterThan(0);
    expect(sync.indexOf("lockUserRows(")).toBeLessThan(
      sync.indexOf("lockVehicleRow("),
    );
    expect(sync.indexOf("lockVehicleRow(")).toBeLessThan(
      sync.indexOf("loadVehiclePlans("),
    );
    // Cancel before send, inside the same transaction.
    expect(sync.indexOf('status: "CANCELLED"')).toBeLessThan(
      sync.indexOf('status: "SENT"'),
    );
    expect(job).toContain("skipDuplicates: true");
    expect(job).not.toMatch(/vin|licensePlate|notes/i);
  });

  it("routes use the shared wrapper; running the job is super-admin only", () => {
    const read = readSource("src/app/api/notifications/read/route.ts");
    const run = readSource("src/app/api/admin/reminder-jobs/route.ts");

    expect(read).toContain("withKnowledgeRoute");
    expect(read).toContain("adminOnly: false");
    expect(run).toContain("withKnowledgeRoute");
    expect(run).toContain("adminOnly: true");
    expect(readSource("src/server/reminders/reminder-management.ts")).toMatch(
      /lockReminderActor\(transaction, actor, \{ adminOnly: true \}\)/,
    );
  });

  it("the command only goes through the job service", () => {
    const script = readSource("scripts/reminders-run.ts");
    expect(script).toContain("runReminderJob(");
    expect(script).not.toMatch(/\$queryRaw|\$executeRaw|maintenanceReminder\./);
    expect(readSource("package.json")).toContain(
      '"reminders:run": "NODE_OPTIONS=--conditions=react-server tsx scripts/reminders-run.ts"',
    );
  });

  it("notifications are filtered by current access when read", () => {
    const queries = readSource("src/server/reminders/reminder-queries.ts");
    expect(queries).toContain(
      "reminder: { vehicle: knowledgeVehicleWhere(viewer) }",
    );
  });

  it("vehicle pages return 404 for invisible vehicles; no loading.tsx", () => {
    const parts = readSource(
      "src/app/dashboard/vehicles/[vehicleId]/parts/page.tsx",
    );
    expect(parts).toContain("notFound()");
    for (const dir of [
      "src/app/dashboard",
      "src/app/dashboard/notifications",
      "src/app/dashboard/calendar",
      "src/app/dashboard/vehicles/[vehicleId]/parts",
    ]) {
      expect(existsSync(path.join(dir, "loading.tsx")), dir).toBe(false);
    }
  });

  it("server components take only components from client modules", () => {
    for (const file of [
      "src/components/reminders/maintenance-calendar.tsx",
      "src/components/reminders/maintenance-todo.tsx",
      "src/components/reminders/parts-history-page.tsx",
    ]) {
      const source = readSource(file);
      expect(source, file).not.toContain('"use client"');
      // A constant imported from a "use client" file is only a reference on
      // the server: the status colours were silently lost that way.
      const fromClient =
        /import \{([^}]*)\} from "@\/components\/maintenance\/vehicle-maintenance-page"/.exec(
          source,
        );
      if (fromClient) {
        expect(fromClient[1]!.trim(), file).toBe("PlanSummary");
      }
    }
  });

  it("navigation and vehicle detail link the new pages", () => {
    const shell = readSource("src/components/dashboard/dashboard-shell.tsx");
    expect(shell).toContain('href: "/dashboard/notifications"');
    expect(shell).toContain('href: "/dashboard/calendar"');
    expect(readSource("src/components/vehicles/vehicle-detail.tsx")).toContain(
      "/parts`",
    );
  });
});
