import { readdirSync, readFileSync } from "node:fs";

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildObdReadings,
  guessObdColumns,
  headerUsesMiles,
  OBD_IMPORT_MAX_ROWS,
  parseObdCsv,
  parseObdTime,
} from "@/lib/obd-import";
import {
  observationShortcutPath,
  resolveObservationPrefill,
} from "@/lib/quick-add";

/**
 * M14: read-only OBD log import and iOS Shortcut prefill. All data here is
 * synthetic; no real vehicle, VIN, plate or account is used.
 */

function readSource(path: string) {
  return readFileSync(path, "utf8");
}

const NOW = new Date("2026-12-13T12:00:00.000Z");

describe("M14 OBD CSV parsing", () => {
  it("parses comma, semicolon and tab files with quotes, BOM and CRLF", () => {
    expect(
      parseObdCsv('﻿time,"Odometer, km"\r\n1,"2,5"\r\n\r\n2,"say ""hi"""\r\n'),
    ).toEqual({
      headers: ["time", "Odometer, km"],
      rows: [
        ["1", "2,5"],
        ["2", 'say "hi"'],
      ],
    });
    expect(parseObdCsv("a;b\n1;2").rows).toEqual([["1", "2"]]);
    expect(parseObdCsv("a\tb\n1\t2").rows).toEqual([["1", "2"]]);
    expect(parseObdCsv("")).toEqual({ headers: [], rows: [] });
  });

  it("guesses columns from common English and Chinese headers", () => {
    expect(
      guessObdColumns([
        "Time",
        "Engine RPM (rpm)",
        "Fuel level (%)",
        "Odometer (km)",
        "Distance to empty (km)",
      ]),
    ).toEqual({ time: 0, fuel: 2, odometer: 3, range: 4 });
    expect(
      guessObdColumns(["时间", "总里程(km)", "电量(%)", "续航里程"]),
    ).toEqual({ time: 0, odometer: 1, soc: 2, range: 3 });
    expect(guessObdColumns(["Speed", "RPM"])).toEqual({});
    expect(headerUsesMiles("Odometer (mi)")).toBe(true);
    expect(headerUsesMiles("Odometer (km)")).toBe(false);
    expect(headerUsesMiles(undefined)).toBe(false);
  });

  it("reads times as ISO, Shanghai local or Unix and rejects impossible dates", () => {
    expect(parseObdTime("2026-12-01T08:00:00Z")?.toISOString()).toBe(
      "2026-12-01T08:00:00.000Z",
    );
    expect(parseObdTime("2026-12-01 08:00:00")?.toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect(parseObdTime("2026/12/01 08:00")?.toISOString()).toBe(
      "2026-12-01T00:00:00.000Z",
    );
    expect(parseObdTime("1764547200")?.toISOString()).toBe(
      "2025-12-01T00:00:00.000Z",
    );
    expect(parseObdTime("1764547200000")?.toISOString()).toBe(
      "2025-12-01T00:00:00.000Z",
    );
    for (const bad of [
      "2026-02-30 10:00",
      "2026-13-01 10:00",
      "yesterday",
      "",
      undefined,
    ]) {
      expect(parseObdTime(bad)).toBeNull();
    }
  });
});

describe("M14 OBD reading builder", () => {
  const csv = [
    "Time,Odometer (km),Fuel level (%),State of charge (%),Range (km)",
    "2026-12-01 08:00:00,12000.04,50,,300",
    "2026-12-01 18:00:00,12030.5,40.6,,280",
    "2026-12-02 09:00:00,12060,,,",
    "2026-12-02 10:00:00,-,-,-,-",
    "not a time,12070,30,,",
    "2026-12-02 11:00:00,12070,130,,",
    "2026-12-31 11:00:00,12090,20,,",
  ].join("\n");
  const parsed = parseObdCsv(csv);
  const columns = guessObdColumns(parsed.headers);

  it("keeps the last reading of each day and counts dropped rows", () => {
    const result = buildObdReadings(parsed, {
      columns,
      distanceUnit: "km",
      sampling: "day",
      allowFuel: true,
      allowSoc: false,
      now: NOW,
    });

    expect(result.readings).toEqual([
      {
        observedAt: "2026-12-01T10:00:00.000Z",
        odometerKm: "12030.5",
        fuelLevelPercent: 41,
        socPercent: null,
        rangeKm: 280,
      },
      {
        observedAt: "2026-12-02T01:00:00.000Z",
        odometerKm: "12060",
        fuelLevelPercent: null,
        socPercent: null,
        rangeKm: null,
      },
    ]);
    expect(result.totalRows).toBe(7);
    expect(result.usableRows).toBe(3);
    expect(result.dropped).toEqual({
      badTime: 1,
      noValue: 1,
      outOfRange: 1,
      future: 1,
      overLimit: 0,
    });
  });

  it("samples per hour, converts miles and drops fields the vehicle cannot record", () => {
    const result = buildObdReadings(parsed, {
      columns,
      distanceUnit: "mi",
      sampling: "hour",
      allowFuel: false,
      allowSoc: true,
      now: NOW,
    });

    expect(result.readings.map((item) => item.odometerKm)).toEqual([
      "19312.2",
      "19361.2",
      "19408.7",
      "19424.8",
    ]);
    expect(result.readings[0]).toMatchObject({
      fuelLevelPercent: null,
      rangeKm: 483,
    });
  });

  it("keeps only the most recent readings over the limit", () => {
    const rows = Array.from({ length: OBD_IMPORT_MAX_ROWS + 5 }, (_, index) => [
      String(1_700_000_000 + index * 3_600),
      String(1_000 + index),
    ]);
    const result = buildObdReadings(
      { headers: ["timestamp", "odometer"], rows },
      {
        columns: { time: 0, odometer: 1 },
        distanceUnit: "km",
        sampling: "hour",
        allowFuel: true,
        allowSoc: true,
        now: NOW,
      },
    );

    expect(result.readings).toHaveLength(OBD_IMPORT_MAX_ROWS);
    expect(result.readings[0]?.odometerKm).toBe("1005");
    expect(result.dropped.overLimit).toBe(5);
  });

  it("reads thousands separators and decimal commas", () => {
    const result = buildObdReadings(
      {
        headers: ["time", "odometer"],
        rows: [
          ["2026-12-01 08:00", "12,345"],
          ["2026-12-02 08:00", "12,345.6"],
          ["2026-12-03 08:00", "12346,5"],
          ["2026-12-04 08:00", "1,2,3"],
          ["2026-12-05 08:00", "12.3.4"],
        ],
      },
      {
        columns: { time: 0, odometer: 1 },
        distanceUnit: "km",
        sampling: "day",
        allowFuel: true,
        allowSoc: true,
        now: NOW,
      },
    );
    expect(result.readings.map((item) => item.odometerKm)).toEqual([
      "12345",
      "12345.6",
      "12346.5",
    ]);
    expect(result.dropped.noValue).toBe(2);
  });

  it("produces nothing without a time column", () => {
    const result = buildObdReadings(parsed, {
      columns: { odometer: 1 },
      distanceUnit: "km",
      sampling: "day",
      allowFuel: true,
      allowSoc: true,
      now: NOW,
    });
    expect(result.readings).toEqual([]);
    expect(result.dropped.badTime).toBe(7);
  });
});

describe("M14 Shortcut prefill", () => {
  it("prefills only well-formed values the vehicle can record", () => {
    expect(
      resolveObservationPrefill(
        { odometer: "012345.6", fuel: "55", soc: "80", range: "420" },
        { powertrain: "GASOLINE" },
      ),
    ).toEqual({
      odometerKm: "12345.6",
      fuelLevelPercent: "55",
      rangeKm: "420",
    });
    expect(
      resolveObservationPrefill(
        { odometer: ["300", "400"], fuel: "55", soc: "080" },
        { powertrain: "BATTERY_ELECTRIC" },
      ),
    ).toEqual({ odometerKm: "300", socPercent: "80" });
    expect(
      resolveObservationPrefill(
        {
          odometer: "12,345",
          fuel: "101",
          soc: "-1",
          range: "5001",
        },
        { powertrain: "PLUG_IN_HYBRID" },
      ),
    ).toEqual({});
    expect(
      resolveObservationPrefill(
        { odometer: "1.25", range: "1e3" },
        { powertrain: "GASOLINE" },
      ),
    ).toEqual({});
  });

  it("builds a same-site link that only opens the form", () => {
    expect(observationShortcutPath("veh 1")).toBe(
      "/dashboard/vehicles/veh%201/odometer?new=OBSERVATION&odometer=",
    );
  });

  it("applies the prefill only when the create dialog is opened", () => {
    const page = readSource(
      "src/app/dashboard/vehicles/[vehicleId]/odometer/page.tsx",
    );
    expect(page).toContain(
      "const prefill = initialCreate\n    ? resolveObservationPrefill(query, data.vehicle)\n    : {};",
    );
    const dialog = readSource(
      "src/components/vehicle-observations/observation-dialog.tsx",
    );
    expect(dialog).toContain("{ ...emptyForm(), ...initialValues }");
  });
});

describe("M14 import validation", async () => {
  const { importVehicleObservationsSchema, OBD_IMPORT_LIMIT } =
    await import("@/server/vehicle-observations/vehicle-observation-validation");
  const reading = {
    observedAt: "2026-12-01T00:00:00.000Z",
    odometerKm: "100",
    fuelLevelPercent: null,
    socPercent: null,
    rangeKm: null,
  };

  it("accepts readings and adds no confirmation, reset or notes", () => {
    const parsed = importVehicleObservationsSchema.parse({
      readings: [reading],
    });
    expect(parsed.readings[0]).toMatchObject({
      odometerKm: "100",
      isOdometerReset: false,
      rollbackConfirmed: false,
      notes: null,
    });
  });

  it("rejects unknown fields, empty readings, too many rows and the future", () => {
    for (const extra of [
      { rollbackConfirmed: true },
      { isOdometerReset: true },
      { notes: "x" },
      { source: "MANUAL" },
    ]) {
      expect(
        importVehicleObservationsSchema.safeParse({
          readings: [{ ...reading, ...extra }],
        }).success,
      ).toBe(false);
    }
    expect(
      importVehicleObservationsSchema.safeParse({
        readings: [{ ...reading, odometerKm: null }],
      }).success,
    ).toBe(false);
    expect(
      importVehicleObservationsSchema.safeParse({ readings: [] }).success,
    ).toBe(false);
    expect(
      importVehicleObservationsSchema.safeParse({
        readings: Array.from({ length: OBD_IMPORT_LIMIT + 1 }, () => reading),
      }).success,
    ).toBe(false);
    expect(
      importVehicleObservationsSchema.safeParse({
        readings: [{ ...reading, observedAt: "2099-01-01T00:00:00Z" }],
      }).success,
    ).toBe(false);
    expect(
      importVehicleObservationsSchema.safeParse({
        readings: [reading],
        vehicleId: "x",
      }).success,
    ).toBe(false);
  });
});

/* ---------------------------------------------------------------- */
/* Service: in-memory Prisma stand-in for the calls the import uses. */

type Row = Record<string, unknown>;

type FakeDb = {
  users: Map<string, Row>;
  vehicles: Map<string, Row>;
  access: Set<string>;
  observations: Row[];
  versions: Row[];
  audit: Row[];
  seq: number;
};

let db: FakeDb;

function createClient() {
  const client = {
    $queryRaw: async () => [],
    session: {
      findUnique: async ({ where }: { where: { id: string } }) => ({
        userId: where.id.replace("session-", ""),
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        db.users.get(where.id) ?? null,
    },
    vehicle: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        db.vehicles.get(where.id) ?? null,
    },
    vehicleAccess: {
      findUnique: async ({
        where,
      }: {
        where: { vehicleId_userId: { vehicleId: string; userId: string } };
      }) =>
        db.access.has(
          `${where.vehicleId_userId.vehicleId}:${where.vehicleId_userId.userId}`,
        )
          ? { id: "access" }
          : null,
    },
    vehicleObservation: {
      findMany: async ({
        where,
      }: {
        where: { vehicleId: string; externalKey?: { in: string[] } };
      }) =>
        db.observations
          .filter(
            (row) =>
              row.vehicleId === where.vehicleId &&
              (!where.externalKey ||
                where.externalKey.in.includes(row.externalKey as string)),
          )
          .map((row) => ({
            id: row.id,
            source: row.source,
            externalKey: row.externalKey,
            createdAt: row.createdAt,
            versions: db.versions
              .filter((version) => version.observationId === row.id)
              .map((version) => ({
                ...version,
                createdBy: { displayName: "成员" },
              })),
          })),
      create: async ({ data }: { data: Row }) => {
        if (
          data.externalKey &&
          db.observations.some(
            (row) =>
              row.vehicleId === data.vehicleId &&
              row.externalKey === data.externalKey,
          )
        ) {
          throw new Error("duplicate externalKey");
        }
        db.seq += 1;
        const row = { id: `obs${db.seq}`, createdAt: new Date(), ...data };
        db.observations.push(row);
        return { id: row.id };
      },
    },
    vehicleObservationVersion: {
      create: async ({ data }: { data: Row }) => {
        db.versions.push({ createdAt: new Date(), ...data });
        return data;
      },
    },
    energyRecord: { findMany: async () => [] },
    serviceRecord: { findMany: async () => [] },
    auditLog: {
      create: async ({ data }: { data: Row }) => {
        db.audit.push(data);
        return data;
      },
    },
  };

  return {
    ...client,
    $transaction: async <T>(
      fn: (transaction: typeof client) => Promise<T>,
      options?: { timeout?: number },
    ) => {
      expect(options?.timeout).toBe(30_000);
      return fn(client);
    },
  };
}

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => createClient(),
}));

describe("M14 OBD import service", async () => {
  const { importVehicleObservations, obdImportKey } =
    await import("@/server/vehicle-observations/vehicle-observation-management");
  const { VehicleObservationError } =
    await import("@/server/vehicle-observations/vehicle-observation-errors");

  const member = {
    userId: "member",
    sessionId: "session-member",
    role: "MEMBER" as const,
    ipAddress: "127.0.0.1",
    userAgent: null,
  };

  function reading(at: string, odometerKm: string | null, extra: Row = {}) {
    return {
      observedAt: new Date(at),
      odometerKm,
      fuelLevelPercent: null,
      socPercent: null,
      rangeKm: null,
      isOdometerReset: false,
      rollbackConfirmed: false,
      notes: null,
      ...extra,
    } as Parameters<typeof obdImportKey>[0];
  }

  beforeEach(() => {
    db = {
      users: new Map([
        [
          "member",
          {
            id: "member",
            role: "MEMBER",
            status: "ACTIVE",
            mustChangePassword: false,
          },
        ],
        [
          "outsider",
          {
            id: "outsider",
            role: "MEMBER",
            status: "ACTIVE",
            mustChangePassword: false,
          },
        ],
      ]),
      vehicles: new Map([
        ["v1", { id: "v1", status: "ACTIVE", powertrain: "GASOLINE" }],
        ["v2", { id: "v2", status: "ARCHIVED", powertrain: "GASOLINE" }],
      ]),
      access: new Set(["v1:member", "v2:member"]),
      observations: [],
      versions: [],
      audit: [],
      seq: 0,
    };
  });

  it("creates OBD_IMPORT readings with content keys and one count-only audit entry", async () => {
    const result = await importVehicleObservations(member, "v1", [
      reading("2026-12-02T00:00:00Z", "1100"),
      reading("2026-12-01T00:00:00Z", "1000", { fuelLevelPercent: 50 }),
    ]);

    expect(result).toEqual({ created: 2, duplicates: 0, skipped: [] });
    expect(db.observations.map((row) => row.source)).toEqual([
      "OBD_IMPORT",
      "OBD_IMPORT",
    ]);
    expect(db.observations[0]?.externalKey).toMatch(/^obd:[0-9a-f]{64}$/);
    expect(db.versions[0]).toMatchObject({
      versionNumber: 1,
      confirmedBelowPrevious: false,
      confirmedAboveNext: false,
      isVoided: false,
      fuelLevelPercent: 50,
    });
    expect(db.audit).toEqual([
      expect.objectContaining({
        action: "VEHICLE_OBSERVATIONS_IMPORTED",
        targetType: "Vehicle",
        targetId: "v1",
        metadata: {
          source: "OBD_IMPORT",
          submitted: 2,
          created: 2,
          duplicates: 0,
          skipped: 0,
        },
      }),
    ]);
    expect(JSON.stringify(db.audit)).not.toContain("1100");
  });

  it("skips readings already imported and repeated rows", async () => {
    const rows = [reading("2026-12-01T00:00:00Z", "1000")];
    await importVehicleObservations(member, "v1", rows);
    const again = await importVehicleObservations(member, "v1", [
      ...rows,
      ...rows,
      reading("2026-12-03T00:00:00Z", "1200"),
    ]);

    expect(again).toEqual({ created: 1, duplicates: 2, skipped: [] });
    expect(db.observations).toHaveLength(2);
  });

  it("never auto-confirms a rollback, against stored or earlier imported readings", async () => {
    await importVehicleObservations(member, "v1", [
      reading("2026-12-05T00:00:00Z", "5000"),
    ]);
    const result = await importVehicleObservations(member, "v1", [
      reading("2026-12-06T00:00:00Z", "4000"),
      reading("2026-12-07T00:00:00Z", "6000"),
      reading("2026-12-08T00:00:00Z", "5500"),
      reading("2026-12-09T00:00:00Z", null, { fuelLevelPercent: 20 }),
    ]);

    expect(result.created).toBe(2);
    expect(result.skipped).toEqual([
      { observedAt: "2026-12-06T00:00:00.000Z", reason: "ROLLBACK" },
      { observedAt: "2026-12-08T00:00:00.000Z", reason: "ROLLBACK" },
    ]);
    expect(
      db.versions.some(
        (version) =>
          version.confirmedBelowPrevious || version.confirmedAboveNext,
      ),
    ).toBe(false);
  });

  it("skips fields the powertrain cannot record", async () => {
    const result = await importVehicleObservations(member, "v1", [
      reading("2026-12-01T00:00:00Z", "1000", { socPercent: 80 }),
    ]);
    expect(result).toEqual({
      created: 0,
      duplicates: 0,
      skipped: [
        {
          observedAt: "2026-12-01T00:00:00.000Z",
          reason: "INCOMPATIBLE_FIELD",
        },
      ],
    });
  });

  it("uses the same access rules as a manual reading", async () => {
    await expect(
      importVehicleObservations(
        { ...member, userId: "outsider", sessionId: "session-outsider" },
        "v1",
        [reading("2026-12-01T00:00:00Z", "1000")],
      ),
    ).rejects.toEqual(new VehicleObservationError("VEHICLE_NOT_FOUND"));
    await expect(
      importVehicleObservations(member, "v2", [
        reading("2026-12-01T00:00:00Z", "1000"),
      ]),
    ).rejects.toEqual(new VehicleObservationError("VEHICLE_ARCHIVED"));
    await expect(
      importVehicleObservations(member, "missing", [
        reading("2026-12-01T00:00:00Z", "1000"),
      ]),
    ).rejects.toEqual(new VehicleObservationError("VEHICLE_NOT_FOUND"));
    expect(db.observations).toHaveLength(0);
    expect(db.audit).toHaveLength(0);
  });

  it("keys on content so a corrected value is a new reading", () => {
    const base = reading("2026-12-01T00:00:00Z", "1000");
    expect(obdImportKey(base)).toBe(obdImportKey({ ...base }));
    expect(obdImportKey(base)).not.toBe(
      obdImportKey({ ...base, odometerKm: "1000.1" }),
    );
    expect(obdImportKey(base).length).toBeLessThanOrEqual(100);
  });

  it("labels imported readings in the timeline", async () => {
    await importVehicleObservations(member, "v1", [
      reading("2026-12-01T00:00:00Z", "1000"),
    ]);
    const { loadVehicleReadings } =
      await import("@/server/vehicle-observations/vehicle-observation-readings");
    const readings = await loadVehicleReadings(
      createClient() as unknown as Parameters<typeof loadVehicleReadings>[0],
      "v1",
    );
    expect(readings[0]?.entry.sourceLabel).toBe("OBD 导入");
    expect(readings[0]?.entry.source).toBe("MANUAL");
  });
});

describe("M14 route, migration and scope", () => {
  const route = readSource(
    "src/app/api/vehicles/[vehicleId]/observations/import/route.ts",
  );
  const migration = readSource(
    "prisma/migrations/20261221090000_obd_import/migration.sql",
  );

  it("guards the import route like the manual route", () => {
    expect(route).toContain("isTrustedRequestOrigin(request)");
    expect(route).toContain("requireObservationActorSnapshot()");
    expect(route).toContain("importVehicleObservationsSchema.safeParse(body)");
    expect(route).not.toMatch(/export async function (GET|PUT|PATCH|DELETE)/);
  });

  it("appends one migration that only widens two enums", () => {
    const names = readdirSync("prisma/migrations").filter((name) =>
      /^\d/.test(name),
    );
    expect(names.at(-1)).toBe("20261221090000_obd_import");
    expect(migration).not.toMatch(/DROP |RENAME |CREATE TABLE|CREATE TRIGGER/);
    expect(
      [...migration.matchAll(/ALTER TABLE `(\w+)` MODIFY `(\w+)`/g)].map(
        (match) => `${match[1]}.${match[2]}`,
      ),
    ).toEqual(["AuditLog.action", "VehicleObservation.source"]);
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((item) => item.trim().replace(/'/g, ""));
    expect(actions).toHaveLength(71);
    expect(actions?.at(-1)).toBe("VEHICLE_OBSERVATIONS_IMPORTED");
    expect(migration).toContain(
      "MODIFY `source` ENUM('MANUAL', 'OBD_IMPORT') NOT NULL DEFAULT 'MANUAL';",
    );
  });

  it("keeps every earlier audit action in order", () => {
    const content = readSource(
      "prisma/migrations/20261220090000_notify_channels/migration.sql",
    );
    const earlier = /MODIFY `action` ENUM\(([^)]*)\)/.exec(content)?.[1];
    expect(earlier).toBeTruthy();
    expect(migration).toContain(`${earlier}, 'VEHICLE_OBSERVATIONS_IMPORTED')`);
  });

  it("adds no brand API client, Bluetooth or serial access", () => {
    const files = [
      "src/lib/obd-import.ts",
      "src/components/vehicle-observations/observation-intake-tools.tsx",
      "src/app/api/vehicles/[vehicleId]/observations/import/route.ts",
    ].map(readSource);
    for (const file of files) {
      expect(file).not.toMatch(
        /navigator\.(bluetooth|serial|usb)|secure-http|fetch\("http/,
      );
    }
    expect(readSource("package.json")).not.toMatch(/bimmer|mybmw|wuling/i);
  });
});
