import { readFileSync } from "node:fs";
import path from "node:path";

import { Prisma } from "@/generated/prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  appendAuditLog: vi.fn(),
  getPrismaClient: vi.fn(),
  lockLatestServiceItemVersionRow: vi.fn(),
  lockServiceItemRow: vi.fn(),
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
  lockLatestServiceItemVersionRow: mocks.lockLatestServiceItemVersionRow,
  lockServiceItemRow: mocks.lockServiceItemRow,
  lockServiceRecordRow: mocks.lockServiceRecordRow,
  lockSessionRow: mocks.lockSessionRow,
  lockUserRow: mocks.lockUserRow,
  lockVehicleAccessRow: mocks.lockVehicleAccessRow,
  lockVehicleRow: mocks.lockVehicleRow,
}));

import {
  correctServiceItem,
  createServiceItem,
} from "@/server/service-items/service-item-management";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const management = readSource(
  "src/server/service-items/service-item-management.ts",
);
const locks = readSource("src/server/db/row-locks.ts");

const mutationActor = {
  userId: "user-1",
  sessionId: "session-1",
  role: "SUPER_ADMIN" as const,
  ipAddress: null,
  userAgent: null,
};

const createInput = {
  category: "PART" as const,
  name: "机油滤芯",
  quantity: "1.000",
  unit: "个",
  totalCost: null,
  source: "UNKNOWN" as const,
  brand: null,
  modelNumber: null,
  partNumber: null,
  supplierName: null,
  purchaseUrl: null,
  notes: null,
};

const correctionInput = {
  ...createInput,
  category: "CONSUMABLE" as const,
  name: "发动机油",
  quantity: "5.500",
  unit: "升",
  totalCost: "360.00",
  source: "SELF_PURCHASED" as const,
  purchaseUrl: "https://example.com/oil",
  correctionReason: "补充实际明细",
};

function setupTransaction(options?: {
  role?: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
  mustChangePassword?: boolean;
  vehicleStatus?: "ACTIVE" | "ARCHIVED";
  hasAccess?: boolean;
}) {
  const serviceItemCreate = vi.fn().mockResolvedValue({ id: "item-1" });
  const versionCreate = vi.fn().mockResolvedValue({ id: "item-version-2" });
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
        id: "vehicle-1",
        status: options?.vehicleStatus ?? "ACTIVE",
      }),
    },
    vehicleAccess: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options?.hasAccess === false ? null : { id: "access-1" },
        ),
    },
    serviceRecord: {
      findFirst: vi.fn().mockResolvedValue({ id: "record-1" }),
    },
    serviceItem: {
      create: serviceItemCreate,
      findFirst: vi.fn().mockResolvedValue({ id: "item-1" }),
    },
    serviceItemVersion: {
      create: versionCreate,
      findFirst: vi.fn().mockResolvedValue({
        versionNumber: 1,
        category: "PART",
        name: "机油滤芯",
        quantity: new Prisma.Decimal("1.000"),
        unit: "个",
        totalCost: null,
        source: "UNKNOWN",
        brand: null,
        modelNumber: null,
        partNumber: null,
        supplierName: null,
        purchaseUrl: null,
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
  return { client, serviceItemCreate, transaction, versionCreate };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.appendAuditLog.mockResolvedValue({ id: "audit-1" });
});

describe("service item create transaction", () => {
  it("uses Session, User, Vehicle, Access, then ServiceRecord lock order", () => {
    const base = management.slice(
      management.indexOf("async function lockAndReadBaseState"),
      management.indexOf("async function requireCreateAccess"),
    );
    const create = management.slice(
      management.indexOf("export async function createServiceItem"),
      management.indexOf("export async function correctServiceItem"),
    );
    expect(base.indexOf("lockSessionRow")).toBeLessThan(
      base.indexOf("lockUserRow"),
    );
    expect(base.indexOf("lockUserRow")).toBeLessThan(
      base.indexOf("lockVehicleRow"),
    );
    expect(management).toContain("lockVehicleAccessRow");
    expect(create.indexOf("requireCreateAccess")).toBeLessThan(
      create.indexOf("lockServiceRecordRow"),
    );
  });

  it("atomically creates Parent, Version 1, then structural AuditLog", async () => {
    const { serviceItemCreate, versionCreate } = setupTransaction();
    await expect(
      createServiceItem(mutationActor, "vehicle-1", "record-1", createInput),
    ).resolves.toEqual({ id: "item-1" });
    expect(serviceItemCreate).toHaveBeenCalledWith({
      data: { serviceRecordId: "record-1", createdByUserId: "user-1" },
      select: { id: true },
    });
    expect(versionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        serviceItemId: "item-1",
        versionNumber: 1,
        quantity: expect.any(Prisma.Decimal),
        totalCost: null,
        source: "UNKNOWN",
      }),
    });
    expect(mocks.appendAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SERVICE_ITEM_CREATED",
        metadata: {
          vehicleId: "vehicle-1",
          serviceRecordId: "record-1",
          itemCategory: "PART",
          versionNumber: 1,
        },
      }),
      expect.anything(),
    );
  });

  it("allows an authorized member on ACTIVE and performs zero writes without access", async () => {
    const allowed = setupTransaction({ role: "MEMBER", hasAccess: true });
    await expect(
      createServiceItem(
        { ...mutationActor, role: "MEMBER" },
        "vehicle-1",
        "record-1",
        createInput,
      ),
    ).resolves.toEqual({ id: "item-1" });
    expect(allowed.serviceItemCreate).toHaveBeenCalledOnce();

    const denied = setupTransaction({ role: "MEMBER", hasAccess: false });
    await expect(
      createServiceItem(
        { ...mutationActor, role: "MEMBER" },
        "vehicle-1",
        "record-1",
        createInput,
      ),
    ).rejects.toMatchObject({ code: "RESOURCE_NOT_FOUND" });
    expect(denied.serviceItemCreate).not.toHaveBeenCalled();
  });

  it.each(["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"] as const)(
    "rejects ARCHIVED creates by %s with zero writes",
    async (role) => {
      const setup = setupTransaction({ role, vehicleStatus: "ARCHIVED" });
      await expect(
        createServiceItem(
          { ...mutationActor, role },
          "vehicle-1",
          "record-1",
          createInput,
        ),
      ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });
      expect(setup.serviceItemCreate).not.toHaveBeenCalled();
    },
  );

  it("rolls back the transaction boundary when Version or Audit creation fails", async () => {
    const versionFailure = setupTransaction();
    versionFailure.versionCreate.mockRejectedValueOnce(
      new Error("version failed"),
    );
    await expect(
      createServiceItem(mutationActor, "vehicle-1", "record-1", createInput),
    ).rejects.toThrow("version failed");
    expect(mocks.appendAuditLog).not.toHaveBeenCalled();

    setupTransaction();
    mocks.appendAuditLog.mockRejectedValueOnce(new Error("audit failed"));
    await expect(
      createServiceItem(mutationActor, "vehicle-1", "record-1", createInput),
    ).rejects.toThrow("audit failed");
  });
});

describe("service item correction transaction", () => {
  it("locks ServiceRecord, Parent, and latest Version before reads and append", () => {
    const correction = management.slice(
      management.indexOf("export async function correctServiceItem"),
    );
    expect(correction.indexOf("lockServiceRecordRow")).toBeLessThan(
      correction.indexOf("serviceRecord.findFirst"),
    );
    expect(correction.indexOf("lockServiceItemRow")).toBeLessThan(
      correction.indexOf("serviceItem.findFirst"),
    );
    expect(correction.indexOf("lockLatestServiceItemVersionRow")).toBeLessThan(
      correction.indexOf("serviceItemVersion.findFirst"),
    );
    expect(locks).toContain("FROM \\`ServiceItem\\`");
    expect(locks).toContain("FROM \\`ServiceItemVersion\\`");
    expect(locks).toContain("FOR UPDATE");
  });

  it("appends Version 2 on ARCHIVED for SUPER_ADMIN without updating old rows", async () => {
    const setup = setupTransaction({ vehicleStatus: "ARCHIVED" });
    await expect(
      correctServiceItem(
        mutationActor,
        "vehicle-1",
        "record-1",
        "item-1",
        correctionInput,
      ),
    ).resolves.toEqual({ versionNumber: 2 });
    expect(setup.versionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        serviceItemId: "item-1",
        versionNumber: 2,
        category: "CONSUMABLE",
        quantity: expect.any(Prisma.Decimal),
        totalCost: expect.any(Prisma.Decimal),
        correctionReason: "补充实际明细",
      }),
    });
    expect(management).not.toMatch(/serviceItem(?:Version)?\.update/);
    expect(management).not.toMatch(/serviceItem(?:Version)?\.delete/);
    expect(setup.transaction.serviceItemVersion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { serviceItemId: "item-1" },
        orderBy: { versionNumber: "desc" },
      }),
    );
    expect(mocks.appendAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "SERVICE_ITEM_CORRECTED",
        targetId: "item-1",
        metadata: expect.objectContaining({
          vehicleId: "vehicle-1",
          serviceRecordId: "record-1",
          versionNumber: 2,
        }),
      }),
      expect.anything(),
    );
  });

  it.each(["FAMILY_ADMIN", "MEMBER"] as const)(
    "rejects corrections by %s",
    async (role) => {
      const setup = setupTransaction({ role, vehicleStatus: "ARCHIVED" });
      await expect(
        correctServiceItem(
          { ...mutationActor, role },
          "vehicle-1",
          "record-1",
          "item-1",
          correctionInput,
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(setup.versionCreate).not.toHaveBeenCalled();
    },
  );

  it("rejects create and correction when a password change is required", async () => {
    const createSetup = setupTransaction({ mustChangePassword: true });
    await expect(
      createServiceItem(mutationActor, "vehicle-1", "record-1", createInput),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(createSetup.serviceItemCreate).not.toHaveBeenCalled();

    const correctionSetup = setupTransaction({ mustChangePassword: true });
    await expect(
      correctServiceItem(
        mutationActor,
        "vehicle-1",
        "record-1",
        "item-1",
        correctionInput,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(correctionSetup.versionCreate).not.toHaveBeenCalled();
  });

  it("rejects an unchanged snapshot and maps P2002 structurally", async () => {
    const setup = setupTransaction();
    await expect(
      correctServiceItem(mutationActor, "vehicle-1", "record-1", "item-1", {
        ...createInput,
        correctionReason: "无效更正",
      }),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
    expect(setup.versionCreate).not.toHaveBeenCalled();
    expect(management).toContain('error.code === "P2002"');
    expect(management).toContain('ServiceItemError("VERSION_CONFLICT")');
  });

  it("keeps correction Audit metadata structural and excludes business values", () => {
    const audit = management.slice(
      management.indexOf("action: AuditAction.SERVICE_ITEM_CORRECTED"),
      management.indexOf("return { versionNumber }"),
    );
    for (const field of [
      "vehicleId",
      "serviceRecordId",
      "itemCategory",
      "versionNumber",
      "changedFields",
    ]) {
      expect(audit).toContain(field);
    }
    for (const sensitive of [
      "name:",
      "quantity:",
      "unit:",
      "totalCost:",
      "brand:",
      "modelNumber:",
      "partNumber:",
      "supplierName:",
      "purchaseUrl:",
      "notes:",
      "correctionReason:",
    ]) {
      expect(audit).not.toContain(sensitive);
    }
  });
});
