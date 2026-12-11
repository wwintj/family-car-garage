import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { analyzeVin, calculateVinCheckDigit } from "@/lib/vin";

/**
 * In-memory stand-in for the Prisma client, covering only the calls the M2
 * services make. All data is synthetic: no real VIN, plate or family data.
 */
type Row = Record<string, unknown>;

type FakeDb = {
  users: Map<string, Row>;
  vehicles: Map<string, Row>;
  access: Set<string>;
  specs: Row[];
  specVersions: Row[];
  observations: Row[];
  observationVersions: Row[];
  energyRecords: Row[];
  serviceRecords: Row[];
  audit: Row[];
  seq: number;
};

let db: FakeDb;

function nextId(prefix: string) {
  db.seq += 1;
  return `${prefix}${db.seq}`;
}

function byVersionDesc(left: Row, right: Row) {
  return (right.versionNumber as number) - (left.versionNumber as number);
}

function withCreator(version: Row) {
  return {
    ...version,
    createdBy: {
      displayName: (db.users.get(version.createdByUserId as string)
        ?.displayName ?? "") as string,
    },
  };
}

function hasAccess(vehicleId: string, userId: string) {
  return db.access.has(`${vehicleId}:${userId}`);
}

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
      findFirst: async ({
        where,
      }: {
        where: {
          id: string;
          accessGrants?: { some: { userId: string } };
        };
      }) => {
        const vehicle = db.vehicles.get(where.id);

        if (
          !vehicle ||
          (where.accessGrants &&
            !hasAccess(where.id, where.accessGrants.some.userId))
        ) {
          return null;
        }

        const specifications = db.specs
          .filter((spec) => spec.vehicleId === where.id)
          .map((spec) => ({
            scope: spec.scope,
            key: spec.key,
            versions: db.specVersions
              .filter((version) => version.specificationId === spec.id)
              .sort(byVersionDesc)
              .map(withCreator),
          }));

        return { ...vehicle, specifications };
      },
    },
    vehicleAccess: {
      findUnique: async ({
        where,
      }: {
        where: { vehicleId_userId: { vehicleId: string; userId: string } };
      }) =>
        hasAccess(
          where.vehicleId_userId.vehicleId,
          where.vehicleId_userId.userId,
        )
          ? { id: "access" }
          : null,
    },
    vehicleSpecification: {
      findUnique: async ({
        where,
      }: {
        where: {
          vehicleId_scope_key: {
            vehicleId: string;
            scope: string;
            key: string;
          };
        };
      }) => {
        const { vehicleId, scope, key } = where.vehicleId_scope_key;
        const spec = db.specs.find(
          (row) =>
            row.vehicleId === vehicleId &&
            row.scope === scope &&
            row.key === key,
        );

        return spec
          ? {
              id: spec.id,
              versions: db.specVersions
                .filter((version) => version.specificationId === spec.id)
                .sort(byVersionDesc)
                .slice(0, 1),
            }
          : null;
      },
      findFirst: async ({
        where,
      }: {
        where: { vehicleId: string; key: string };
      }) =>
        db.specs.find(
          (row) => row.vehicleId === where.vehicleId && row.key === where.key,
        ) ?? null,
      count: async ({
        where,
      }: {
        where: { vehicleId: string; scope: string };
      }) =>
        db.specs.filter(
          (row) =>
            row.vehicleId === where.vehicleId && row.scope === where.scope,
        ).length,
      create: async ({ data }: { data: Row }) => {
        const row = { id: nextId("spec"), createdAt: new Date(), ...data };
        db.specs.push(row);
        return { id: row.id };
      },
    },
    vehicleSpecificationVersion: {
      create: async ({ data }: { data: Row }) => {
        const row = { id: nextId("specv"), createdAt: new Date(), ...data };
        db.specVersions.push(row);
        return row;
      },
    },
    vehicleObservation: {
      findMany: async ({ where }: { where: { vehicleId: string } }) =>
        db.observations
          .filter((row) => row.vehicleId === where.vehicleId)
          .map((row) => ({
            id: row.id,
            createdAt: row.createdAt,
            versions: db.observationVersions
              .filter((version) => version.observationId === row.id)
              .sort(byVersionDesc)
              .map(withCreator),
          })),
      findFirst: async ({
        where,
      }: {
        where: { id: string; vehicleId: string };
      }) => {
        const row = db.observations.find(
          (item) => item.id === where.id && item.vehicleId === where.vehicleId,
        );

        return row
          ? {
              id: row.id,
              versions: db.observationVersions
                .filter((version) => version.observationId === row.id)
                .sort(byVersionDesc)
                .slice(0, 1),
            }
          : null;
      },
      create: async ({ data }: { data: Row }) => {
        const row = { id: nextId("obs"), createdAt: new Date(), ...data };
        db.observations.push(row);
        return { id: row.id };
      },
    },
    vehicleObservationVersion: {
      create: async ({ data }: { data: Row }) => {
        const row = { id: nextId("obsv"), createdAt: new Date(), ...data };
        db.observationVersions.push(row);
        return row;
      },
    },
    energyRecord: {
      findMany: async ({ where }: { where: { vehicleId: string } }) =>
        db.energyRecords
          .filter((row) => row.vehicleId === where.vehicleId)
          .map((row) => ({
            id: row.id,
            type: row.type,
            createdAt: row.createdAt,
            versions: [withCreator(row.version as Row)],
          })),
    },
    serviceRecord: {
      findMany: async ({ where }: { where: { vehicleId: string } }) =>
        db.serviceRecords
          .filter((row) => row.vehicleId === where.vehicleId)
          .map((row) => ({
            id: row.id,
            createdAt: row.createdAt,
            versions: [withCreator(row.version as Row)],
          })),
    },
    auditLog: {
      create: async ({ data }: { data: Row }) => {
        db.audit.push(data);
        return data;
      },
    },
  };

  return {
    ...client,
    $transaction: async <T>(fn: (transaction: typeof client) => Promise<T>) =>
      fn(client),
  };
}

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: () => createClient(),
}));

const { setVehicleSpecification, removeVehicleSpecification } =
  await import("@/server/vehicle-specs/vehicle-spec-management");
const { getVehicleSpecPageForUser } =
  await import("@/server/vehicle-specs/vehicle-spec-queries");
const { createVehicleObservation, patchVehicleObservation } =
  await import("@/server/vehicle-observations/vehicle-observation-management");
const { getVehicleObservationPageForUser } =
  await import("@/server/vehicle-observations/vehicle-observation-queries");
const { VehicleSpecError } =
  await import("@/server/vehicle-specs/vehicle-spec-errors");
const { VehicleObservationError } =
  await import("@/server/vehicle-observations/vehicle-observation-errors");

const admin = {
  userId: "admin",
  sessionId: "session-admin",
  role: "SUPER_ADMIN" as const,
};
const member = {
  userId: "member",
  sessionId: "session-member",
  role: "MEMBER" as const,
};
const outsider = {
  userId: "outsider",
  sessionId: "session-outsider",
  role: "MEMBER" as const,
};
const ctx = { ipAddress: null, userAgent: null };

function addVehicle(id: string, powertrain: string, status = "ACTIVE") {
  db.vehicles.set(id, {
    id,
    name: `测试车${id}`,
    brand: "TestBrand",
    model: `Model-${id}`,
    powertrain,
    status,
  });
}

function addEnergy(
  vehicleId: string,
  type: "FUEL" | "CHARGING",
  occurredAt: string,
  odometerKm: string | null,
  endSoc: number | null = null,
) {
  db.energyRecords.push({
    id: nextId("energy"),
    vehicleId,
    type,
    createdAt: new Date(occurredAt),
    version: {
      occurredAt: new Date(occurredAt),
      odometerKm: odometerKm === null ? null : new Prisma.Decimal(odometerKm),
      endSoc,
      createdByUserId: "admin",
    },
  });
}

function addService(vehicleId: string, occurredAt: string, odometerKm: string) {
  db.serviceRecords.push({
    id: nextId("service"),
    vehicleId,
    createdAt: new Date(occurredAt),
    version: {
      type: "MAINTENANCE",
      occurredAt: new Date(occurredAt),
      odometerKm: new Prisma.Decimal(odometerKm),
      title: "定期保养",
      createdByUserId: "admin",
    },
  });
}

function observation(observedAt: string, fields: Record<string, unknown> = {}) {
  return {
    observedAt: new Date(observedAt),
    odometerKm: null,
    fuelLevelPercent: null,
    socPercent: null,
    rangeKm: null,
    isOdometerReset: false,
    rollbackConfirmed: false,
    notes: null,
    ...fields,
  } as Parameters<typeof createVehicleObservation>[2];
}

function setSpec(
  fields: Partial<Parameters<typeof setVehicleSpecification>[2]>,
) {
  return {
    action: "set" as const,
    scope: "ORIGINAL" as const,
    key: "engineModel",
    value: "TEST-ENGINE",
    unit: null,
    customLabel: null,
    source: "MANUAL" as const,
    sourceNote: null,
    confirmation: "CONFIRMED" as const,
    reason: null,
    ...fields,
  };
}

beforeEach(() => {
  db = {
    users: new Map([
      [
        "admin",
        {
          id: "admin",
          role: "SUPER_ADMIN",
          status: "ACTIVE",
          mustChangePassword: false,
          displayName: "管理员",
        },
      ],
      [
        "member",
        {
          id: "member",
          role: "MEMBER",
          status: "ACTIVE",
          mustChangePassword: false,
          displayName: "成员",
        },
      ],
      [
        "outsider",
        {
          id: "outsider",
          role: "MEMBER",
          status: "ACTIVE",
          mustChangePassword: false,
          displayName: "无权限成员",
        },
      ],
    ]),
    vehicles: new Map(),
    access: new Set(),
    specs: [],
    specVersions: [],
    observations: [],
    observationVersions: [],
    energyRecords: [],
    serviceRecords: [],
    audit: [],
    seq: 0,
  };
});

describe("technical profile service", () => {
  it("lets only an active super admin edit, and keeps archived vehicles read-only", async () => {
    addVehicle("v1", "GASOLINE");
    addVehicle("v2", "GASOLINE", "ARCHIVED");
    db.access.add("v1:member");

    await expect(
      setVehicleSpecification({ ...member, ...ctx }, "v1", setSpec({})),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      setVehicleSpecification({ ...admin, ...ctx }, "v2", setSpec({})),
    ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });
    await expect(
      setVehicleSpecification({ ...admin, ...ctx }, "missing", setSpec({})),
    ).rejects.toBeInstanceOf(VehicleSpecError);
    expect(db.specVersions).toHaveLength(0);
  });

  it("rejects catalog fields that do not apply to the powertrain", async () => {
    addVehicle("ev", "BATTERY_ELECTRIC");

    await expect(
      setVehicleSpecification(
        { ...admin, ...ctx },
        "ev",
        setSpec({ key: "engineModel" }),
      ),
    ).rejects.toMatchObject({ code: "SPEC_NOT_APPLICABLE" });
  });

  it("appends versions, refuses no-op saves and removes by appending", async () => {
    addVehicle("v1", "GASOLINE");

    await expect(
      setVehicleSpecification({ ...admin, ...ctx }, "v1", setSpec({})),
    ).resolves.toMatchObject({ versionNumber: 1 });
    await expect(
      setVehicleSpecification({ ...admin, ...ctx }, "v1", setSpec({})),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
    await expect(
      setVehicleSpecification(
        { ...admin, ...ctx },
        "v1",
        setSpec({ confirmation: "UNCONFIRMED" }),
      ),
    ).resolves.toMatchObject({ versionNumber: 2 });
    await expect(
      removeVehicleSpecification({ ...admin, ...ctx }, "v1", {
        action: "remove",
        scope: "ORIGINAL",
        key: "engineModel",
        reason: "录错车型",
      }),
    ).resolves.toEqual({ versionNumber: 3 });
    await expect(
      removeVehicleSpecification({ ...admin, ...ctx }, "v1", {
        action: "remove",
        scope: "ORIGINAL",
        key: "engineModel",
        reason: "再次删除",
      }),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });

    expect(db.specs).toHaveLength(1);
    expect(db.specVersions.map((version) => version.isRemoved)).toEqual([
      false,
      false,
      true,
    ]);
  });

  it("writes audit metadata without parameter values", async () => {
    addVehicle("v1", "GASOLINE");
    await setVehicleSpecification(
      { ...admin, ...ctx },
      "v1",
      setSpec({ value: "SECRET-VALUE" }),
    );

    expect(db.audit).toHaveLength(1);
    expect(db.audit[0]).toMatchObject({
      action: "VEHICLE_SPEC_CHANGED",
      targetType: "VehicleSpecification",
    });
    expect(JSON.stringify(db.audit[0])).not.toContain("SECRET-VALUE");
  });

  it("creates custom keys on the server and only reuses this vehicle's keys", async () => {
    addVehicle("v1", "GASOLINE");
    addVehicle("v2", "GASOLINE");

    const created = await setVehicleSpecification(
      { ...admin, ...ctx },
      "v1",
      setSpec({ key: "custom.new", customLabel: "内饰颜色", value: "黑色" }),
    );

    expect(created?.key).toMatch(/^custom\.[a-f0-9]{12}$/);
    await expect(
      setVehicleSpecification(
        { ...admin, ...ctx },
        "v1",
        setSpec({
          scope: "CURRENT",
          key: created!.key,
          customLabel: "内饰颜色",
          value: "棕色",
        }),
      ),
    ).resolves.toMatchObject({ versionNumber: 1 });
    await expect(
      setVehicleSpecification(
        { ...admin, ...ctx },
        "v2",
        setSpec({ key: created!.key, customLabel: "内饰颜色", value: "红色" }),
      ),
    ).rejects.toMatchObject({ code: "SPEC_NOT_FOUND" });
  });

  it("hides the profile from users without vehicle access", async () => {
    addVehicle("v1", "GASOLINE");
    db.access.add("v1:member");

    expect(
      await getVehicleSpecPageForUser({ id: "outsider", role: "MEMBER" }, "v1"),
    ).toBeNull();
    expect(
      await getVehicleSpecPageForUser({ id: "member", role: "MEMBER" }, "v1"),
    ).not.toBeNull();
  });
});

describe("unified odometer service", () => {
  it("lets authorized users record readings and hides the vehicle from others", async () => {
    addVehicle("v1", "GASOLINE");
    db.access.add("v1:member");

    await expect(
      createVehicleObservation(
        { ...outsider, ...ctx },
        "v1",
        observation("2026-12-01T00:00:00Z", { odometerKm: "1000" }),
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
    await expect(
      createVehicleObservation(
        { ...member, ...ctx },
        "v1",
        observation("2026-12-01T00:00:00Z", { odometerKm: "1000" }),
      ),
    ).resolves.toMatchObject({ rollbackConfirmed: false });
    expect(
      await getVehicleObservationPageForUser(
        { id: "outsider", role: "MEMBER" },
        "v1",
      ),
    ).toBeNull();
  });

  it("rejects readings on archived vehicles and fields the powertrain lacks", async () => {
    addVehicle("gas", "GASOLINE");
    addVehicle("old", "GASOLINE", "ARCHIVED");

    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "gas",
        observation("2026-12-01T00:00:00Z", { socPercent: 50 }),
      ),
    ).rejects.toMatchObject({ code: "INCOMPATIBLE_FIELD" });
    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "old",
        observation("2026-12-01T00:00:00Z", { odometerKm: "1" }),
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });
  });

  it("requires an explicit choice when a reading rolls back against a business record", async () => {
    addVehicle("v1", "GASOLINE");
    addEnergy("v1", "FUEL", "2026-11-01T00:00:00Z", "20000");

    const error = await createVehicleObservation(
      { ...admin, ...ctx },
      "v1",
      observation("2026-12-01T00:00:00Z", { odometerKm: "19000" }),
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(VehicleObservationError);
    expect(error).toMatchObject({
      code: "ODOMETER_ROLLBACK",
      rollback: {
        previous: { odometerKm: "20000.0", sourceLabel: "加油" },
        next: null,
      },
    });
    expect(db.observations).toHaveLength(0);

    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "v1",
        observation("2026-12-01T00:00:00Z", {
          odometerKm: "19000",
          rollbackConfirmed: true,
        }),
      ),
    ).resolves.toMatchObject({ rollbackConfirmed: true });
    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "v1",
        observation("2026-12-02T00:00:00Z", {
          odometerKm: "5",
          isOdometerReset: true,
        }),
      ),
    ).resolves.toMatchObject({ rollbackConfirmed: false });
  });

  it("does not ask again when correcting a reading whose drop was already confirmed by its neighbour", async () => {
    addVehicle("v1", "GASOLINE");
    const first = await createVehicleObservation(
      { ...admin, ...ctx },
      "v1",
      observation("2026-12-01T00:00:00Z", {
        odometerKm: "151000",
        fuelLevelPercent: 40,
      }),
    );
    await createVehicleObservation(
      { ...admin, ...ctx },
      "v1",
      observation("2026-12-02T00:00:00Z", {
        odometerKm: "150900",
        rollbackConfirmed: true,
      }),
    );

    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "v1", first.id, {
        action: "correct",
        ...observation("2026-12-01T00:00:00Z", {
          odometerKm: "151000",
          fuelLevelPercent: 45,
        }),
        correctionReason: "油量看错",
      }),
    ).resolves.toEqual({ versionNumber: 2, voided: false });
    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "v1",
        observation("2026-12-03T00:00:00Z", { odometerKm: "150000" }),
      ),
    ).rejects.toMatchObject({ code: "ODOMETER_ROLLBACK" });
  });

  it("does not store a rollback acknowledgement when there is no rollback", async () => {
    addVehicle("v1", "GASOLINE");

    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "v1",
        observation("2026-12-01T00:00:00Z", {
          odometerKm: "100",
          rollbackConfirmed: true,
        }),
      ),
    ).resolves.toMatchObject({ rollbackConfirmed: false });
    expect(db.observationVersions[0]).toMatchObject({
      confirmedBelowPrevious: false,
      confirmedAboveNext: false,
    });
  });

  it("lets only super admins correct or void, always by appending a version", async () => {
    addVehicle("v1", "GASOLINE");
    db.access.add("v1:member");
    const { id } = await createVehicleObservation(
      { ...member, ...ctx },
      "v1",
      observation("2026-12-01T00:00:00Z", { odometerKm: "1000" }),
    );
    const correction = {
      action: "correct" as const,
      ...observation("2026-12-01T00:00:00Z", { odometerKm: "1100" }),
      correctionReason: "看错一位",
    };

    await expect(
      patchVehicleObservation({ ...member, ...ctx }, "v1", id, correction),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "v1", id, correction),
    ).resolves.toEqual({ versionNumber: 2, voided: false });
    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "v1", id, correction),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "v1", id, {
        action: "void",
        correctionReason: "重复录入",
      }),
    ).resolves.toEqual({ versionNumber: 3, voided: true });
    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "v1", id, {
        action: "void",
        correctionReason: "重复录入",
      }),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
    await expect(
      patchVehicleObservation({ ...admin, ...ctx }, "other", id, correction),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });

    expect(db.observationVersions).toHaveLength(3);
    expect(db.audit.map((row) => row.action)).toEqual([
      "VEHICLE_OBSERVATION_CREATED",
      "VEHICLE_OBSERVATION_CORRECTED",
      "VEHICLE_OBSERVATION_CORRECTED",
    ]);
    expect(JSON.stringify(db.audit)).not.toContain("1100");
  });

  it("merges all sources without copying, and leaves voided readings out of the timeline", async () => {
    addVehicle("v1", "GASOLINE");
    addEnergy("v1", "FUEL", "2026-10-01T00:00:00Z", "10000");
    addService("v1", "2026-11-01T00:00:00Z", "11000");
    const { id } = await createVehicleObservation(
      { ...admin, ...ctx },
      "v1",
      observation("2026-12-01T00:00:00Z", {
        odometerKm: "99999",
        rangeKm: 400,
      }),
    );
    await patchVehicleObservation({ ...admin, ...ctx }, "v1", id, {
      action: "void",
      correctionReason: "录错",
    });

    const page = await getVehicleObservationPageForUser(
      { id: "admin", role: "SUPER_ADMIN" },
      "v1",
    );

    expect(page?.entries.map((entry) => entry.sourceLabel)).toEqual([
      "保养",
      "加油",
    ]);
    expect(page?.voided).toHaveLength(1);
    expect(page?.current.odometer).toMatchObject({
      value: "11000.0",
      needsReview: false,
    });
    expect(page?.current.range).toBeNull();
    expect(page?.conflictCount).toBe(0);
    expect(db.energyRecords).toHaveLength(1);
    expect(db.serviceRecords).toHaveLength(1);
  });
});

describe("anonymous three-vehicle scenarios", () => {
  it("an older petrol car without VIN gets a manual profile and odometer history", async () => {
    addVehicle("older", "GASOLINE");

    await setVehicleSpecification(
      { ...admin, ...ctx },
      "older",
      setSpec({ key: "engineModel", value: "ENGINE-A" }),
    );
    await setVehicleSpecification(
      { ...admin, ...ctx },
      "older",
      setSpec({
        key: "engineOilCapacity",
        value: "5.0",
        unit: "L",
        confirmation: "UNCONFIRMED",
      }),
    );
    addEnergy("older", "FUEL", "2026-09-01T00:00:00Z", "150200.5");
    await createVehicleObservation(
      { ...admin, ...ctx },
      "older",
      observation("2026-12-01T00:00:00Z", {
        odometerKm: "151000",
        fuelLevelPercent: 40,
      }),
    );

    const profile = await getVehicleSpecPageForUser(
      { id: "admin", role: "SUPER_ADMIN" },
      "older",
    );
    const status = await getVehicleObservationPageForUser(
      { id: "admin", role: "SUPER_ADMIN" },
      "older",
    );

    expect(
      profile?.specs.map((spec) => [spec.key, spec.latest.confirmation]),
    ).toEqual([
      ["engineModel", "CONFIRMED"],
      ["engineOilCapacity", "UNCONFIRMED"],
    ]);
    expect(status?.current.odometer?.value).toBe("151000.0");
    expect(status?.current.fuelLevel?.value).toBe(40);
    expect(status?.current.soc).toBeNull();
  });

  it("a newer petrol car with a synthetic VIN merges dealer service mileage", async () => {
    addVehicle("newer", "GASOLINE");
    const draft = "LTESTAB10N0000325";
    const vin = `${draft.slice(0, 8)}${calculateVinCheckDigit(draft)}${draft.slice(9)}`;

    expect(
      analyzeVin(vin, {
        modelYear: 2022,
        now: new Date("2026-12-12T00:00:00Z"),
      }),
    ).toMatchObject({
      valid: true,
      region: "ASIA",
      checkDigit: { status: "VALID" },
      modelYearConflict: false,
    });

    addService("newer", "2025-06-01T00:00:00Z", "20000");
    addService("newer", "2026-06-01T00:00:00Z", "30000");
    await expect(
      createVehicleObservation(
        { ...admin, ...ctx },
        "newer",
        observation("2026-03-01T00:00:00Z", { odometerKm: "31000" }),
      ),
    ).rejects.toMatchObject({
      code: "ODOMETER_ROLLBACK",
      rollback: {
        previous: null,
        next: { odometerKm: "30000.0", sourceLabel: "保养" },
      },
    });

    const status = await getVehicleObservationPageForUser(
      { id: "admin", role: "SUPER_ADMIN" },
      "newer",
    );
    expect(status?.current.odometer).toMatchObject({
      value: "30000.0",
      sourceLabel: "保养",
    });
  });

  it("a small electric car takes SOC from charging, and a wheel change keeps the original spec", async () => {
    addVehicle("mini-ev", "BATTERY_ELECTRIC");
    db.access.add("mini-ev:member");

    addEnergy("mini-ev", "CHARGING", "2026-11-20T00:00:00Z", "8000", 95);
    await createVehicleObservation(
      { ...member, ...ctx },
      "mini-ev",
      observation("2026-11-10T00:00:00Z", {
        odometerKm: "7900",
        rangeKm: 120,
        socPercent: 60,
      }),
    );
    await expect(
      createVehicleObservation(
        { ...member, ...ctx },
        "mini-ev",
        observation("2026-12-01T00:00:00Z", { fuelLevelPercent: 50 }),
      ),
    ).rejects.toMatchObject({ code: "INCOMPATIBLE_FIELD" });

    await setVehicleSpecification(
      { ...admin, ...ctx },
      "mini-ev",
      setSpec({ key: "wheelSizeFront", value: "12 英寸", source: "DOCUMENT" }),
    );
    await setVehicleSpecification(
      { ...admin, ...ctx },
      "mini-ev",
      setSpec({
        scope: "CURRENT",
        key: "wheelSizeFront",
        value: "13 英寸",
        reason: "更换轮毂",
      }),
    );

    const status = await getVehicleObservationPageForUser(
      { id: "member", role: "MEMBER" },
      "mini-ev",
    );
    const profile = await getVehicleSpecPageForUser(
      { id: "member", role: "MEMBER" },
      "mini-ev",
    );
    const wheels = profile?.specs.filter(
      (spec) => spec.key === "wheelSizeFront",
    );

    expect(status?.current.soc).toMatchObject({
      value: 95,
      sourceLabel: "充电",
    });
    expect(status?.current.range).toMatchObject({
      value: 120,
      sourceLabel: "手动",
    });
    expect(status?.current.odometer?.value).toBe("8000.0");
    expect(
      wheels?.map((spec) => [
        spec.scope,
        spec.latest.value,
        spec.history.length,
      ]),
    ).toEqual([
      ["ORIGINAL", "12 英寸", 1],
      ["CURRENT", "13 英寸", 1],
    ]);
  });
});
