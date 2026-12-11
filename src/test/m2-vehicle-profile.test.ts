import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildOdometerTimeline,
  checkOdometerRollback,
  odometerToTenths,
  type OdometerReadingInput,
} from "@/lib/odometer-timeline";
import {
  getQuickAddActions,
  resolveObservationQuickAdd,
} from "@/lib/quick-add";
import {
  canRecordFuelLevel,
  canRecordSoc,
} from "@/lib/vehicle-observation-types";
import {
  VEHICLE_SPEC_CATALOG,
  isCustomSpecKey,
  listSpecDefinitionsForPowertrain,
  validateSpecValue,
} from "@/lib/vehicle-spec-catalog";
import {
  analyzeVin,
  calculateVinCheckDigit,
  describeVinAnalysis,
  getVinModelYearCandidates,
  getVinRegion,
  normalizeVin,
} from "@/lib/vin";
import {
  createVehicleObservationSchema,
  patchVehicleObservationSchema,
} from "@/server/vehicle-observations/vehicle-observation-validation";
import { vehicleSpecMutationSchema } from "@/server/vehicle-specs/vehicle-spec-validation";
import {
  summarizeVinProviders,
  hasOnlineVinDecoder,
} from "@/server/vin/vin-providers";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

/** Builds a synthetic VIN with a correct check digit. Not a real vehicle. */
function syntheticVin(prefix8: string, suffix8: string): string {
  const draft = `${prefix8}0${suffix8}`;
  return `${prefix8}${calculateVinCheckDigit(draft)}${suffix8}`;
}

describe("VIN structure analysis", () => {
  it("computes the ISO 3779 check digit", () => {
    // Widely published sample VIN used in check-digit documentation.
    expect(calculateVinCheckDigit("1M8GDM9AXKP042788")).toBe("X");
    expect(analyzeVin("1M8GDM9AXKP042788")).toMatchObject({
      valid: true,
      checkDigit: { status: "VALID" },
    });
  });

  it("reports a mismatching check digit as a warning, not an invalid VIN", () => {
    const vin = syntheticVin("LTESTAB1", "D0000001");
    const altered = `${vin.slice(0, 8)}${vin[8] === "1" ? "2" : "1"}${vin.slice(9)}`;
    const analysis = analyzeVin(altered);

    expect(analyzeVin(vin)).toMatchObject({
      valid: true,
      checkDigit: { status: "VALID" },
    });
    expect(analysis).toMatchObject({
      valid: true,
      checkDigit: { status: "MISMATCH" },
    });
    expect(describeVinAnalysis(analysis).join("")).toContain("不一致");
  });

  it("rejects wrong length and the letters I, O and Q", () => {
    expect(analyzeVin("")).toMatchObject({ valid: false, issue: "EMPTY" });
    expect(analyzeVin("LTESTAB10D00001")).toMatchObject({
      valid: false,
      issue: "WRONG_LENGTH",
    });
    expect(analyzeVin("LTESTAB10D000000I")).toMatchObject({
      valid: false,
      issue: "FORBIDDEN_LETTER",
    });
    expect(analyzeVin("LTESTAB10D00000_1")).toMatchObject({
      valid: false,
    });
  });

  it("normalizes spaces, hyphens and lowercase", () => {
    expect(normalizeVin(" ltest-ab1 0d00 00001 ")).toBe("LTESTAB10D0000001");
  });

  it("gives only the ISO 3780 region, never a make or model", () => {
    expect(getVinRegion("L")).toBe("ASIA");
    expect(getVinRegion("W")).toBe("EUROPE");
    expect(getVinRegion("1")).toBe("NORTH_AMERICA");
    expect(getVinRegion("0")).toBeNull();

    const analysis = analyzeVin(syntheticVin("WTESTAB1", "N0000001"));
    expect(analysis).toMatchObject({
      valid: true,
      wmi: "WTE",
      region: "EUROPE",
    });
    expect(Object.keys(analysis)).not.toContain("make");
    expect(Object.keys(analysis)).not.toContain("model");
  });

  it("lists every model year candidate instead of guessing", () => {
    expect(getVinModelYearCandidates("D", 2027)).toEqual([1983, 2013]);
    expect(getVinModelYearCandidates("N", 2027)).toEqual([1992, 2022]);
    expect(getVinModelYearCandidates("1", 2027)).toEqual([2001]);
    expect(getVinModelYearCandidates("0", 2027)).toEqual([]);
    expect(getVinModelYearCandidates("U", 2027)).toEqual([]);
  });

  it("flags a filled-in year that matches no candidate", () => {
    const vin = syntheticVin("LTESTAB1", "N0000001");
    const now = new Date("2026-12-12T00:00:00Z");

    expect(analyzeVin(vin, { modelYear: 2022, now })).toMatchObject({
      modelYearConflict: false,
    });
    expect(analyzeVin(vin, { modelYear: 2013, now })).toMatchObject({
      modelYearConflict: true,
    });
    expect(analyzeVin(vin, { modelYear: null, now })).toMatchObject({
      modelYearConflict: false,
    });
  });

  it("registers only the offline provider and sends nothing externally", () => {
    const providers = summarizeVinProviders();

    expect(providers).toHaveLength(1);
    expect(providers[0]).toMatchObject({
      id: "local-structure",
      availability: "AVAILABLE",
      capabilities: ["STRUCTURE"],
      sendsVinExternally: false,
    });
    expect(hasOnlineVinDecoder()).toBe(false);
  });
});

describe("technical profile catalog", () => {
  it("has unique keys and a unit list for every number field", () => {
    const keys = VEHICLE_SPEC_CATALOG.map((definition) => definition.key);

    expect(new Set(keys).size).toBe(keys.length);
    for (const definition of VEHICLE_SPEC_CATALOG) {
      if (definition.valueType === "NUMBER") {
        expect(definition.units.length).toBeGreaterThan(0);
      }
      expect(isCustomSpecKey(definition.key)).toBe(false);
    }
  });

  it("filters fields by powertrain", () => {
    const electric = listSpecDefinitionsForPowertrain("BATTERY_ELECTRIC").map(
      (definition) => definition.key,
    );
    const gasoline = listSpecDefinitionsForPowertrain("GASOLINE").map(
      (definition) => definition.key,
    );

    expect(electric).toContain("batteryCapacity");
    expect(electric).not.toContain("engineModel");
    expect(gasoline).toContain("engineModel");
    expect(gasoline).not.toContain("batteryCapacity");
    expect(
      listSpecDefinitionsForPowertrain("PLUG_IN_HYBRID").map((d) => d.key),
    ).toEqual(expect.arrayContaining(["engineModel", "batteryCapacity"]));
  });

  it("validates values and units against the catalog", () => {
    expect(validateSpecValue("displacement", "2.0", "L")).toBeNull();
    expect(validateSpecValue("displacement", "2.0", "kg")).toContain("单位");
    expect(validateSpecValue("displacement", "2.0", null)).toContain("单位");
    expect(validateSpecValue("displacement", "约2升", "L")).toContain("数字");
    expect(validateSpecValue("displacement", "-1", "L")).toContain("数字");
    expect(validateSpecValue("productionDate", "2013-02-30", null)).toContain(
      "日期",
    );
    expect(validateSpecValue("productionDate", "2013-02-28", null)).toBeNull();
    expect(validateSpecValue("engineModel", "TEST-01", "L")).toContain(
      "不需要单位",
    );
    expect(validateSpecValue("unknownKey", "1", null)).toBe("参数不存在");
    expect(validateSpecValue("custom.abc123", "任意文本", "件")).toBeNull();
  });

  it("requires a label for custom parameters and rejects labels on catalog keys", () => {
    const base = {
      action: "set",
      scope: "ORIGINAL",
      value: "黑色",
      unit: null,
      source: "MANUAL",
      confirmation: "CONFIRMED",
    };

    expect(
      vehicleSpecMutationSchema.safeParse({ ...base, key: "custom.new" })
        .success,
    ).toBe(false);
    expect(
      vehicleSpecMutationSchema.safeParse({
        ...base,
        key: "custom.new",
        customLabel: "内饰颜色",
      }).success,
    ).toBe(true);
    expect(
      vehicleSpecMutationSchema.safeParse({
        ...base,
        key: "engineModel",
        customLabel: "x",
      }).success,
    ).toBe(false);
    expect(
      vehicleSpecMutationSchema.safeParse({ ...base, key: "engineModel" })
        .success,
    ).toBe(true);
    expect(
      vehicleSpecMutationSchema.safeParse({ ...base, key: "engine; DROP" })
        .success,
    ).toBe(false);
  });

  it("requires a reason to remove a parameter", () => {
    expect(
      vehicleSpecMutationSchema.safeParse({
        action: "remove",
        scope: "CURRENT",
        key: "wheelSizeFront",
        reason: "",
      }).success,
    ).toBe(false);
    expect(
      vehicleSpecMutationSchema.safeParse({
        action: "remove",
        scope: "CURRENT",
        key: "custom.new",
        reason: "x",
      }).success,
    ).toBe(false);
  });
});

function reading(
  id: string,
  observedAt: string,
  odometerKm: string,
  extra: Partial<OdometerReadingInput> = {},
): OdometerReadingInput {
  return {
    id,
    source: "MANUAL",
    observedAt,
    odometerKm,
    createdAt: "2026-12-12T00:00:00.000Z",
    ...extra,
  };
}

describe("odometer timeline", () => {
  it("compares in tenths without floating point", () => {
    expect(odometerToTenths("12345.6")).toBe(123456);
    expect(odometerToTenths("12345")).toBe(123450);
    expect(() => odometerToTenths("1.25")).toThrow();
  });

  it("returns nothing when there are no readings", () => {
    expect(buildOdometerTimeline([])).toEqual({
      entries: [],
      current: null,
      conflictCount: 0,
    });
  });

  it("orders by observation time, not entry time, so backfill is not a conflict", () => {
    const timeline = buildOdometerTimeline([
      reading("b", "2026-06-01T00:00:00Z", "20000"),
      reading("a", "2025-01-01T00:00:00Z", "10000", {
        createdAt: "2026-12-12T08:00:00Z",
      }),
    ]);

    expect(timeline.entries.map((entry) => entry.id)).toEqual(["a", "b"]);
    expect(timeline.conflictCount).toBe(0);
    expect(timeline.current?.id).toBe("b");
  });

  it("marks both readings of an unexplained rollback as conflicts", () => {
    const timeline = buildOdometerTimeline([
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("typo", "2026-02-01T00:00:00Z", "100500"),
      reading("c", "2026-03-01T00:00:00Z", "10800"),
    ]);

    expect(timeline.entries.map((entry) => entry.status)).toEqual([
      "OK",
      "CONFLICT",
      "CONFLICT",
    ]);
    expect(timeline.conflictCount).toBe(2);
  });

  it("uses the latest reading as current, not the maximum", () => {
    const timeline = buildOdometerTimeline([
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("typo", "2026-02-01T00:00:00Z", "100500"),
      reading("c", "2026-03-01T00:00:00Z", "10800"),
    ]);

    expect(timeline.current?.id).toBe("c");
    expect(timeline.current?.odometerKm).toBe("10800");
    expect(timeline.current?.status).toBe("CONFLICT");
  });

  it("accepts an acknowledged rollback without counting a conflict", () => {
    const timeline = buildOdometerTimeline([
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("b", "2026-02-01T00:00:00Z", "9990", {
        confirmedBelowPrevious: true,
      }),
    ]);

    expect(timeline.entries.map((entry) => entry.status)).toEqual([
      "CONFIRMED_ROLLBACK",
      "CONFIRMED_ROLLBACK",
    ]);
    expect(timeline.conflictCount).toBe(0);
  });

  it("starts a new segment at a meter replacement", () => {
    const timeline = buildOdometerTimeline([
      reading("a", "2026-01-01T00:00:00Z", "150000"),
      reading("new-meter", "2026-02-01T00:00:00Z", "12", {
        isOdometerReset: true,
      }),
      reading("c", "2026-03-01T00:00:00Z", "1500"),
    ]);

    expect(
      timeline.entries.map((entry) => [entry.segment, entry.status]),
    ).toEqual([
      [0, "OK"],
      [1, "OK"],
      [1, "OK"],
    ]);
    expect(timeline.entries[1]?.startsSegment).toBe(true);
    expect(timeline.current?.odometerKm).toBe("1500");
  });

  it("orders same-time readings by source, entry time and id deterministically", () => {
    const at = "2026-05-01T00:00:00Z";
    const input = [
      reading("s", at, "100", { source: "SERVICE_RECORD" }),
      reading("e", at, "100", { source: "ENERGY_RECORD" }),
      reading("m2", at, "100", { createdAt: "2026-05-02T00:00:00Z" }),
      reading("m1", at, "100", { createdAt: "2026-05-01T00:00:00Z" }),
    ];
    const order = buildOdometerTimeline(input).entries.map((entry) => entry.id);

    expect(order).toEqual(["m1", "m2", "e", "s"]);
    expect(
      buildOdometerTimeline([...input].reverse()).entries.map((e) => e.id),
    ).toEqual(order);
  });

  it("detects a new reading that is lower than the one before or higher than the one after", () => {
    const existing = [
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("b", "2026-03-01T00:00:00Z", "12000"),
    ];

    expect(
      checkOdometerRollback(
        existing,
        reading("new", "2026-04-01T00:00:00Z", "11000"),
      ),
    ).toMatchObject({ previous: { id: "b" }, next: null });
    expect(
      checkOdometerRollback(
        existing,
        reading("new", "2026-02-01T00:00:00Z", "13000"),
      ),
    ).toMatchObject({ previous: null, next: { id: "b" } });
    expect(
      checkOdometerRollback(
        existing,
        reading("new", "2026-02-01T00:00:00Z", "11000"),
      ),
    ).toEqual({ previous: null, next: null });
    expect(
      checkOdometerRollback(
        existing,
        reading("new", "2026-04-01T00:00:00Z", "5", { isOdometerReset: true }),
      ),
    ).toEqual({ previous: null, next: null });
  });
});

describe("rollback acknowledgements", () => {
  it("never lets one confirmed drop hide a later, different drop", () => {
    const timeline = buildOdometerTimeline([
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("b", "2026-02-01T00:00:00Z", "9990", {
        confirmedBelowPrevious: true,
      }),
      reading("c", "2026-03-01T00:00:00Z", "9000"),
    ]);

    expect(timeline.entries.map((entry) => entry.status)).toEqual([
      "CONFIRMED_ROLLBACK",
      "CONFLICT",
      "CONFLICT",
    ]);
  });

  it("covers a backfilled reading confirmed as higher than the next one", () => {
    const timeline = buildOdometerTimeline([
      reading("old", "2026-01-01T00:00:00Z", "12000", {
        confirmedAboveNext: true,
      }),
      reading("later", "2026-02-01T00:00:00Z", "11000"),
    ]);

    expect(timeline.conflictCount).toBe(0);
  });

  it("does not ask again when the neighbouring reading already acknowledged the rollback", () => {
    const existing = [
      reading("a", "2026-01-01T00:00:00Z", "10000"),
      reading("b", "2026-02-01T00:00:00Z", "9990", {
        confirmedBelowPrevious: true,
      }),
    ];

    // Correcting "a" (re-submitted without its own flag) still sits above "b".
    expect(
      checkOdometerRollback(
        existing.filter((item) => item.id !== "a"),
        reading("a", "2026-01-01T00:00:00Z", "10000"),
      ),
    ).toEqual({ previous: null, next: null });
    // A new, unacknowledged drop after "b" is still reported.
    expect(
      checkOdometerRollback(
        existing,
        reading("c", "2026-03-01T00:00:00Z", "9000"),
      ),
    ).toMatchObject({ previous: { id: "b" } });
  });
});

describe("observation input", () => {
  const now = new Date().toISOString();

  it("needs at least one reading and a reading for a meter replacement", () => {
    expect(
      createVehicleObservationSchema.safeParse({ observedAt: now }).success,
    ).toBe(false);
    expect(
      createVehicleObservationSchema.safeParse({
        observedAt: now,
        rangeKm: 120,
      }).success,
    ).toBe(true);
    expect(
      createVehicleObservationSchema.safeParse({
        observedAt: now,
        socPercent: 80,
        isOdometerReset: true,
      }).success,
    ).toBe(false);
  });

  it("keeps missing values distinct from zero", () => {
    const parsed = createVehicleObservationSchema.parse({
      observedAt: now,
      odometerKm: "0",
    });

    expect(parsed.odometerKm).toBe("0");
    expect(parsed.socPercent).toBeNull();
    expect(parsed.fuelLevelPercent).toBeNull();
  });

  it("rejects bad percentages, precision and future times", () => {
    for (const body of [
      { observedAt: now, socPercent: 101 },
      { observedAt: now, fuelLevelPercent: -1 },
      { observedAt: now, odometerKm: "100.25" },
      { observedAt: now, odometerKm: "-5" },
      {
        observedAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        rangeKm: 1,
      },
    ]) {
      expect(createVehicleObservationSchema.safeParse(body).success).toBe(
        false,
      );
    }
  });

  it("requires a reason for corrections and voids", () => {
    expect(
      patchVehicleObservationSchema.safeParse({
        action: "void",
        correctionReason: "",
      }).success,
    ).toBe(false);
    expect(
      patchVehicleObservationSchema.safeParse({
        action: "correct",
        observedAt: now,
        odometerKm: "1",
        correctionReason: "录错",
      }).success,
    ).toBe(true);
  });

  it("allows fuel level and SOC only where the powertrain has them", () => {
    expect(canRecordFuelLevel("GASOLINE")).toBe(true);
    expect(canRecordSoc("GASOLINE")).toBe(false);
    expect(canRecordFuelLevel("BATTERY_ELECTRIC")).toBe(false);
    expect(canRecordSoc("BATTERY_ELECTRIC")).toBe(true);
    expect(canRecordSoc("PLUG_IN_HYBRID")).toBe(true);
    expect(canRecordFuelLevel("PLUG_IN_HYBRID")).toBe(true);
  });

  it("opens the reading dialog from quick add only for active vehicles", () => {
    expect(
      resolveObservationQuickAdd("OBSERVATION", { status: "ACTIVE" }),
    ).toBe(true);
    expect(
      resolveObservationQuickAdd("OBSERVATION", { status: "ARCHIVED" }),
    ).toBe(false);
    expect(resolveObservationQuickAdd("FUEL", { status: "ACTIVE" })).toBe(
      false,
    );
    expect(
      getQuickAddActions({ id: "v", name: "x", powertrain: "GASOLINE" }).at(-1)
        ?.href,
    ).toBe("/dashboard/vehicles/v/odometer?new=OBSERVATION");
  });
});

describe("M2 schema and migration", () => {
  const schema = readSource("prisma/schema.prisma");
  const migration = readSource(
    "prisma/migrations/20261212090000_vehicle_m2_specs_observations/migration.sql",
  );

  it("does not change any earlier migration", () => {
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
    };

    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex")).toBe(hash);
    }
  });

  it("keeps the vehicle identifiers unique as decided for C4", () => {
    expect(schema).toMatch(
      /licensePlate\s+String\?\s+@unique @db\.VarChar\(32\)/,
    );
    expect(schema).toMatch(/vin\s+String\?\s+@unique @db\.Char\(17\)/);
  });

  it("appends the three new audit actions after the existing 21", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(24);
    expect(actions?.slice(0, 21)).toEqual([
      "LOGIN_SUCCESS",
      "LOGIN_FAILED",
      "LOGOUT",
      "PASSWORD_CHANGED",
      "SUPER_ADMIN_BOOTSTRAPPED",
      "SESSION_REVOKED",
      "USER_CREATED",
      "USER_UPDATED",
      "USER_STATUS_CHANGED",
      "USER_PASSWORD_RESET",
      "VEHICLE_CREATED",
      "VEHICLE_UPDATED",
      "VEHICLE_STATUS_CHANGED",
      "VEHICLE_ACCESS_GRANTED",
      "VEHICLE_ACCESS_REVOKED",
      "ENERGY_RECORD_CREATED",
      "ENERGY_RECORD_CORRECTED",
      "SERVICE_RECORD_CREATED",
      "SERVICE_RECORD_CORRECTED",
      "SERVICE_ITEM_CREATED",
      "SERVICE_ITEM_CORRECTED",
    ]);
    expect(actions?.slice(21)).toEqual([
      "VEHICLE_SPEC_CHANGED",
      "VEHICLE_OBSERVATION_CREATED",
      "VEHICLE_OBSERVATION_CORRECTED",
    ]);
  });

  it("makes all four new tables immutable with triggers", () => {
    for (const table of [
      "VehicleSpecification",
      "VehicleSpecificationVersion",
      "VehicleObservation",
      "VehicleObservationVersion",
    ]) {
      expect(migration).toContain(`CREATE TABLE \`${table}\``);
      for (const operation of ["UPDATE", "DELETE"]) {
        expect(migration).toContain(
          `BEFORE ${operation} ON \`${table}\`\nFOR EACH ROW\nSIGNAL SQLSTATE '45000'`,
        );
      }
    }
    expect(migration.match(/CREATE TRIGGER/g)).toHaveLength(8);
    expect(migration).not.toMatch(
      /DROP |ALTER TABLE `(Vehicle|EnergyRecord\w*|ServiceRecord\w*|ServiceItem\w*)`/,
    );
  });

  it("stores readings as nullable decimals and keeps an idempotency key per vehicle", () => {
    expect(migration).toContain("`odometerKm` DECIMAL(10, 1) NULL");
    expect(migration).toContain(
      "UNIQUE INDEX `VehicleObservation_vehicleId_externalKey_key`(`vehicleId`, `externalKey`)",
    );
    expect(migration).toContain(
      "UNIQUE INDEX `VehicleSpecification_vehicleId_scope_key_key`(`vehicleId`, `scope`, `key`)",
    );
  });
});
