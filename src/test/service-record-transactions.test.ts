import { readFileSync } from "node:fs";
import path from "node:path";

import { Prisma } from "@/generated/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appendAuditLog: vi.fn(),
  getPrismaClient: vi.fn(),
  lockLatestServiceRecordVersionRow: vi.fn(),
  lockServiceRecordRow: vi.fn(),
  lockSessionRow: vi.fn(),
  lockUserRow: vi.fn(),
  lockVehicleAccessRow: vi.fn(),
  lockVehicleRow: vi.fn(),
}));

vi.mock("@/server/auth/audit", () => ({
  appendAuditLog: mocks.appendAuditLog,
}));

vi.mock("@/server/db/prisma", () => ({
  getPrismaClient: mocks.getPrismaClient,
}));

vi.mock("@/server/db/row-locks", () => ({
  lockLatestServiceRecordVersionRow: mocks.lockLatestServiceRecordVersionRow,
  lockServiceRecordRow: mocks.lockServiceRecordRow,
  lockSessionRow: mocks.lockSessionRow,
  lockUserRow: mocks.lockUserRow,
  lockVehicleAccessRow: mocks.lockVehicleAccessRow,
  lockVehicleRow: mocks.lockVehicleRow,
}));

import {
  correctServiceRecord,
  createServiceRecord,
} from "@/server/service-records/service-record-management";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const service = readSource(
  "src/server/service-records/service-record-management.ts",
);
const locks = readSource("src/server/db/row-locks.ts");

const mutationActor = {
  userId: "ci-super-admin",
  sessionId: "ci-session",
  role: "SUPER_ADMIN" as const,
  ipAddress: null,
  userAgent: null,
};

const correctionInput = {
  type: "REPAIR" as const,
  occurredAt: new Date("2026-07-31T02:00:00.000Z"),
  odometerKm: null,
  title: "发动机维修",
  totalCost: "650.00",
  providerName: "CI Repair Center",
  locationName: null,
  description: null,
  notes: null,
  correctionReason: "CI synthetic correction",
};

function createTransaction(options?: {
  role?: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  mustChangePassword?: boolean;
  vehicleStatus?: "ACTIVE" | "ARCHIVED";
}) {
  const serviceRecordCreate = vi
    .fn()
    .mockResolvedValue({ id: "ci-service-record" });
  const serviceRecordVersionCreate = vi.fn().mockResolvedValue({
    id: "ci-service-record-version-2",
  });
  const transaction = {
    session: {
      findUnique: vi.fn().mockResolvedValue({
        userId: mutationActor.userId,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
      }),
    },
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: mutationActor.userId,
        role: options?.role ?? "SUPER_ADMIN",
        status: "ACTIVE",
        mustChangePassword: options?.mustChangePassword ?? false,
      }),
    },
    vehicle: {
      findUnique: vi.fn().mockResolvedValue({
        id: "ci-archived-vehicle",
        status: options?.vehicleStatus ?? "ARCHIVED",
      }),
    },
    vehicleAccess: {
      findUnique: vi.fn().mockResolvedValue({ id: "ci-access" }),
    },
    serviceRecord: {
      create: serviceRecordCreate,
      findFirst: vi.fn().mockResolvedValue({ id: "ci-service-record" }),
    },
    serviceRecordVersion: {
      create: serviceRecordVersionCreate,
      findFirst: vi.fn().mockResolvedValue({
        versionNumber: 1,
        type: "MAINTENANCE",
        occurredAt: new Date("2026-07-31T01:00:00.000Z"),
        odometerKm: null,
        title: "更换机油",
        totalCost: new Prisma.Decimal("500.00"),
        providerName: "CI Service Center",
        locationName: null,
        description: null,
        notes: null,
      }),
    },
  };
  const client = {
    $transaction: vi.fn(
      async (callback: (value: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    ),
  };

  mocks.getPrismaClient.mockReturnValue(client);

  return {
    serviceRecordCreate,
    serviceRecordVersionCreate,
    transaction,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appendAuditLog.mockResolvedValue({ id: "ci-audit-log" });
});

describe("service record create transaction", () => {
  it("uses the Session, User, Vehicle, and conditional access lock order", () => {
    const base = service.slice(
      service.indexOf("async function lockAndReadBaseState"),
      service.indexOf("async function requireCreateAccess"),
    );
    const access = service.slice(
      service.indexOf("async function requireCreateAccess"),
      service.indexOf("function mapVersionConflict"),
    );

    expect(base.indexOf("lockSessionRow")).toBeLessThan(
      base.indexOf("lockUserRow"),
    );
    expect(base.indexOf("lockUserRow")).toBeLessThan(
      base.indexOf("lockVehicleRow"),
    );
    expect(access).toContain('actor.role !== "SUPER_ADMIN"');
    expect(access).toContain("lockVehicleAccessRow");
    expect(access).toContain("vehicleAccess.findUnique");
  });

  it("revalidates the session, actor, password gate, vehicle, and access", () => {
    for (const contract of [
      "currentSession.revokedAt !== null",
      "currentSession.expiresAt <= now",
      'currentActor.status !== "ACTIVE"',
      "currentActor.mustChangePassword",
      'vehicle.status !== "ACTIVE"',
      "VEHICLE_NOT_FOUND",
      "VEHICLE_ARCHIVED",
    ]) {
      expect(service).toContain(contract);
    }
  });

  it("atomically creates Parent, Version 1, and a safe AuditLog", () => {
    const create = service.slice(
      service.indexOf("export async function createServiceRecord"),
      service.indexOf("export async function correctServiceRecord"),
    );

    expect(create).toContain("getPrismaClient().$transaction");
    expect(create).toContain("transaction.serviceRecord.create");
    expect(create).toContain("transaction.serviceRecordVersion.create");
    expect(create).toContain("versionNumber: 1");
    expect(create).toContain("input.occurredAt ?? new Date()");
    expect(create).toContain("AuditAction.SERVICE_RECORD_CREATED");
    expect(create.indexOf("serviceRecord.create")).toBeLessThan(
      create.indexOf("serviceRecordVersion.create"),
    );
    expect(create.indexOf("serviceRecordVersion.create")).toBeLessThan(
      create.indexOf("appendAuditLog"),
    );
  });
});

describe("service record correction transaction", () => {
  it("locks Parent then latest Version before reading and appending", () => {
    const correction = service.slice(
      service.indexOf("export async function correctServiceRecord"),
    );

    expect(correction.indexOf("lockServiceRecordRow")).toBeLessThan(
      correction.indexOf("serviceRecord.findFirst"),
    );
    expect(
      correction.indexOf("lockLatestServiceRecordVersionRow"),
    ).toBeLessThan(correction.indexOf("serviceRecordVersion.findFirst"));
    expect(locks).toContain("FROM \\`ServiceRecord\\`");
    expect(locks).toContain("FROM \\`ServiceRecordVersion\\`");
    expect(locks).toContain("FOR UPDATE");
  });

  it("only appends N+1, leaves Parent and old Versions untouched, and maps races", () => {
    const correction = service.slice(
      service.indexOf("export async function correctServiceRecord"),
    );

    expect(correction).toContain("latestVersion.versionNumber + 1");
    expect(correction).toContain("calculateChangedServiceFields");
    expect(correction).toContain('ServiceRecordError("NO_CHANGES")');
    expect(correction).toContain("AuditAction.SERVICE_RECORD_CORRECTED");
    expect(service).toContain('error.code === "P2002"');
    expect(correction).not.toMatch(/serviceRecord(?:Version)?\.update/);
    expect(correction).not.toMatch(/serviceRecord(?:Version)?\.delete/);
  });

  it("keeps Audit metadata structural and excludes business values", () => {
    const audit = service.slice(
      service.indexOf("action: AuditAction.SERVICE_RECORD_CORRECTED"),
      service.indexOf("return { versionNumber }"),
    );

    expect(audit).toContain("vehicleId:");
    expect(audit).toContain("recordType:");
    expect(audit).toContain("versionNumber");
    expect(audit).toContain("changedFields");
    for (const sensitive of [
      "totalCost:",
      "odometerKm:",
      "title:",
      "providerName:",
      "locationName:",
      "description:",
      "notes:",
      "correctionReason:",
    ]) {
      expect(audit).not.toContain(sensitive);
    }
  });
});

describe("archived service record transaction behavior", () => {
  it("lets an initialized super admin append N+1 to an archived vehicle", async () => {
    const { serviceRecordVersionCreate } = createTransaction();

    await expect(
      correctServiceRecord(
        mutationActor,
        "ci-archived-vehicle",
        "ci-service-record",
        correctionInput,
      ),
    ).resolves.toEqual({ versionNumber: 2 });

    expect(serviceRecordVersionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        serviceRecordId: "ci-service-record",
        versionNumber: 2,
        type: "REPAIR",
        correctionReason: "CI synthetic correction",
      }),
    });
    expect(mocks.appendAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SERVICE_RECORD_CORRECTED",
        metadata: expect.objectContaining({
          recordType: "REPAIR",
          versionNumber: 2,
        }),
      }),
      expect.anything(),
    );
  });

  it.each(["FAMILY_ADMIN", "MEMBER"] as const)(
    "rejects archived corrections by %s",
    async (role) => {
      const { serviceRecordVersionCreate } = createTransaction({ role });

      await expect(
        correctServiceRecord(
          { ...mutationActor, role },
          "ci-archived-vehicle",
          "ci-service-record",
          correctionInput,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(serviceRecordVersionCreate).not.toHaveBeenCalled();
    },
  );

  it("rejects archived corrections while a password change is required", async () => {
    const { serviceRecordVersionCreate } = createTransaction({
      mustChangePassword: true,
    });

    await expect(
      correctServiceRecord(
        mutationActor,
        "ci-archived-vehicle",
        "ci-service-record",
        correctionInput,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(serviceRecordVersionCreate).not.toHaveBeenCalled();
  });

  it.each(["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"] as const)(
    "rejects archived creates by %s",
    async (role) => {
      const { serviceRecordCreate } = createTransaction({ role });

      await expect(
        createServiceRecord({ ...mutationActor, role }, "ci-archived-vehicle", {
          type: "MAINTENANCE",
          occurredAt: null,
          odometerKm: null,
          title: "更换机油",
          totalCost: "500.00",
          providerName: null,
          locationName: null,
          description: null,
          notes: null,
        }),
      ).rejects.toMatchObject({
        code: "VEHICLE_ARCHIVED",
      });
      expect(serviceRecordCreate).not.toHaveBeenCalled();
    },
  );

  it("allows an authorized member to create on an active vehicle", async () => {
    const { serviceRecordCreate, serviceRecordVersionCreate } =
      createTransaction({
        role: "MEMBER",
        vehicleStatus: "ACTIVE",
      });

    await expect(
      createServiceRecord(
        { ...mutationActor, role: "MEMBER" },
        "ci-archived-vehicle",
        {
          type: "MAINTENANCE",
          occurredAt: null,
          odometerKm: null,
          title: "更换机油",
          totalCost: "500.00",
          providerName: null,
          locationName: null,
          description: null,
          notes: null,
        },
      ),
    ).resolves.toEqual({ id: "ci-service-record" });
    expect(serviceRecordCreate).toHaveBeenCalledOnce();
    expect(serviceRecordVersionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        serviceRecordId: "ci-service-record",
        versionNumber: 1,
      }),
    });
  });
});
