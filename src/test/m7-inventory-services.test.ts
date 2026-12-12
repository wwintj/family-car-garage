import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { Prisma } from "@/generated/prisma/client";
import { normalizeDecimal } from "@/lib/inventory-math";
import {
  createPurchaseSchema,
  operationSchema,
  partFieldsSchema,
} from "@/server/inventory/inventory-validation";

/**
 * The inventory services against an in-memory stand-in for the Prisma calls
 * they make. Transactions are serialised (like the part row lock) and roll
 * back on error, so stock rules, idempotency and the unique-key race can be
 * checked without a database. Real MySQL behaviour (locks, triggers, CHECK)
 * is covered by the isolated-database end-to-end run. Synthetic data only.
 */
type Row = Record<string, unknown>;

type Db = {
  sessions: Row[];
  users: Row[];
  vehicles: Row[];
  access: Row[];
  attachments: Row[];
  parts: Row[];
  fits: Row[];
  purchases: Row[];
  lines: Row[];
  batches: Row[];
  operations: Row[];
  movements: Row[];
  installations: Row[];
  shopping: Row[];
  audit: Row[];
  seq: number;
};

const empty = (): Db => ({
  sessions: [],
  users: [],
  vehicles: [],
  access: [],
  attachments: [],
  parts: [],
  fits: [],
  purchases: [],
  lines: [],
  batches: [],
  operations: [],
  movements: [],
  installations: [],
  shopping: [],
  audit: [],
  seq: 0,
});

let db: Db = empty();
let transactionCount = 0;

const nextId = (prefix: string) => `${prefix}${(db.seq += 1)}`;
const q = (value: unknown) => normalizeDecimal(String(value), 3);

function uniqueViolation(): never {
  throw new Prisma.PrismaClientKnownRequestError("duplicate key", {
    code: "P2002",
    clientVersion: Prisma.prismaVersion.client,
  });
}

function insert(table: Row[], prefix: string, data: Row): Row {
  const row = {
    id: nextId(prefix),
    seq: db.seq,
    createdAt: new Date(),
    ...data,
  };
  table.push(row);
  return row;
}

const movementsOf = (operationId: string) =>
  db.movements
    .filter((movement) => movement.operationId === operationId)
    .sort((left, right) => Number(left.seq) - Number(right.seq));

function hydrateOperation(row: Row | undefined): Row | null {
  if (!row) return null;
  const reversal = db.operations.find(
    (operation) => operation.reversesOperationId === row.id,
  );
  return {
    ...row,
    movements: movementsOf(String(row.id)),
    reversedBy: reversal
      ? { id: reversal.id, movements: movementsOf(String(reversal.id)) }
      : null,
    derived: db.operations
      .filter(
        (operation) =>
          operation.sourceOperationId === row.id &&
          operation.kind === "RETURN_FROM_USE",
      )
      .map((operation) => hydrateOperation(operation)),
    installations: db.installations.filter(
      (installation) =>
        installation.operationId === row.id && installation.voidedAt === null,
    ),
  };
}

function hydratePurchase(row: Row | undefined): Row | null {
  if (!row) return null;
  return {
    ...row,
    lines: db.lines
      .filter((line) => line.purchaseId === row.id)
      .sort((left, right) => Number(left.lineNumber) - Number(right.lineNumber))
      .map((line) => ({
        ...line,
        batch:
          db.batches.find((batch) => batch.purchaseLineId === line.id) ?? null,
      })),
  };
}

const orThrow = <T>(value: T | null): T => {
  if (value === null) throw new Error("not found");
  return value;
};

const byId =
  (table: () => Row[]) =>
  ({ where }: { where: { id: string } }) =>
    table().find((row) => row.id === where.id) ?? null;

function findOperation({
  where,
}: {
  where: { id?: string; idempotencyKey?: string };
}) {
  return hydrateOperation(
    db.operations.find((operation) =>
      where.id !== undefined
        ? operation.id === where.id
        : operation.idempotencyKey === where.idempotencyKey,
    ),
  );
}

function findPurchase({
  where,
}: {
  where: { id?: string; idempotencyKey?: string };
}) {
  return hydratePurchase(
    db.purchases.find((purchase) =>
      where.id !== undefined
        ? purchase.id === where.id
        : purchase.idempotencyKey === where.idempotencyKey,
    ),
  );
}

let queue: Promise<unknown> = Promise.resolve();

const fake = {
  $transaction: (run: (tx: unknown) => Promise<unknown>) => {
    const result = queue.then(async () => {
      transactionCount += 1;
      const snapshot = structuredClone(db);
      try {
        return await run(fake);
      } catch (error) {
        db = snapshot;
        throw error;
      }
    });
    queue = result.catch(() => undefined);
    return result;
  },
  $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const sql = strings.join("?");
    const partId = values[0];
    if (sql.includes("FROM `Part`")) {
      return db.parts
        .filter((part) => part.id === partId)
        .map((part) => ({ id: part.id, isArchived: part.isArchived ? 1 : 0 }));
    }
    if (sql.includes("FROM `InventoryBatch`")) {
      return db.batches
        .filter((batch) => batch.partId === partId)
        .sort((left, right) =>
          String(left.receivedOn) === String(right.receivedOn)
            ? Number(left.seq) - Number(right.seq)
            : String(left.receivedOn) < String(right.receivedOn)
              ? -1
              : 1,
        )
        .map((batch) => ({
          id: batch.id,
          onHand: q(batch.onHand),
          quantityReceived: q(batch.quantityReceived),
          unitCost: batch.unitCost === null ? null : String(batch.unitCost),
          purchaseLineId: batch.purchaseLineId ?? null,
          openedOn: batch.openedOn ?? null,
        }));
    }
    throw new Error(`unexpected raw query: ${sql}`);
  },
  session: { findUnique: byId(() => db.sessions) },
  user: { findUnique: byId(() => db.users) },
  vehicle: { findUnique: byId(() => db.vehicles) },
  vehicleAccess: {
    findUnique: ({
      where,
    }: {
      where: { vehicleId_userId: { vehicleId: string; userId: string } };
    }) =>
      db.access.find(
        (grant) =>
          grant.vehicleId === where.vehicleId_userId.vehicleId &&
          grant.userId === where.vehicleId_userId.userId,
      ) ?? null,
  },
  attachment: {
    findFirst: ({ where }: { where: Row }) =>
      db.attachments.find(
        (attachment) =>
          attachment.id === where.id &&
          (where.vehicleId === undefined ||
            attachment.vehicleId === where.vehicleId) &&
          attachment.status === where.status,
      ) ?? null,
  },
  auditLog: {
    create: ({ data }: { data: Row }) => insert(db.audit, "aud", data),
  },
  part: {
    create: ({ data }: { data: Row }) =>
      insert(db.parts, "part", { isArchived: false, ...data }),
    findUnique: byId(() => db.parts),
    findUniqueOrThrow: (args: { where: { id: string } }) =>
      orThrow(byId(() => db.parts)(args)),
    update: ({ where, data }: { where: { id: string }; data: Row }) =>
      Object.assign(byId(() => db.parts)({ where })!, data),
  },
  partCompatibility: {
    findFirst: ({ where }: { where: Row }) =>
      [...db.fits]
        .reverse()
        .find(
          (fit) =>
            fit.partId === where.partId && fit.vehicleId === where.vehicleId,
        ) ?? null,
    create: ({ data }: { data: Row }) => insert(db.fits, "fit", data),
  },
  partPurchase: {
    findUnique: findPurchase,
    findUniqueOrThrow: (args: { where: { id: string } }) =>
      orThrow(findPurchase(args)),
    create: ({ data }: { data: Row }) => {
      if (
        db.purchases.some((row) => row.idempotencyKey === data.idempotencyKey)
      ) {
        uniqueViolation();
      }
      return insert(db.purchases, "pur", { status: "ACTIVE", ...data });
    },
    update: ({ where, data }: { where: { id: string }; data: Row }) => {
      const row = byId(() => db.purchases)({ where })!;
      if (row.status !== "ACTIVE") throw new Error("trigger: immutable");
      return Object.assign(row, data);
    },
  },
  partPurchaseLine: {
    create: ({ data }: { data: Row }) => insert(db.lines, "line", data),
    findUniqueOrThrow: ({ where }: { where: { id: string } }) => {
      const line = orThrow(byId(() => db.lines)({ where }));
      return {
        ...line,
        purchase: db.purchases.find(
          (purchase) => purchase.id === line.purchaseId,
        ),
      };
    },
  },
  inventoryBatch: {
    create: ({ data }: { data: Row }) =>
      insert(db.batches, "bat", { openedOn: null, location: null, ...data }),
    findUniqueOrThrow: (args: { where: { id: string } }) =>
      orThrow(byId(() => db.batches)(args)),
    update: ({ where, data }: { where: { id: string }; data: Row }) => {
      const row = byId(() => db.batches)({ where })!;
      if (data.onHand !== undefined && q(data.onHand).startsWith("-")) {
        throw new Error("CHECK constraint InventoryBatch_onHand_nonnegative");
      }
      if (data.openedOn !== undefined && row.openedOn !== null) {
        throw new Error("trigger: openedOn once");
      }
      return Object.assign(row, data);
    },
  },
  inventoryOperation: {
    findUnique: findOperation,
    findUniqueOrThrow: (args: { where: { id: string } }) =>
      orThrow(findOperation(args)),
    findMany: ({ where }: { where: Row }) =>
      db.operations
        .filter(
          (operation) =>
            operation.sourceOperationId === where.sourceOperationId &&
            operation.kind === where.kind,
        )
        .map((operation) => hydrateOperation(operation)),
    create: ({ data }: { data: Row }) => {
      if (
        db.operations.some(
          (row) =>
            row.idempotencyKey === data.idempotencyKey ||
            (data.reversesOperationId &&
              row.reversesOperationId === data.reversesOperationId),
        )
      ) {
        uniqueViolation();
      }
      return insert(db.operations, "op", {
        vehicleId: null,
        sourceOperationId: null,
        reversesOperationId: null,
        refundAmount: null,
        ...data,
      });
    },
  },
  inventoryMovement: {
    create: ({ data }: { data: Row }) => insert(db.movements, "mov", data),
    createMany: ({ data }: { data: Row[] }) => {
      data.forEach((row) => insert(db.movements, "mov", row));
      return { count: data.length };
    },
  },
  partInstallation: {
    create: ({ data }: { data: Row }) =>
      insert(db.installations, "ins", { voidedAt: null, ...data }),
    findUnique: byId(() => db.installations),
    update: ({ where, data }: { where: { id: string }; data: Row }) =>
      Object.assign(byId(() => db.installations)({ where })!, data),
  },
  partShoppingItem: {
    create: ({ data }: { data: Row }) =>
      insert(db.shopping, "shp", { status: "OPEN", ...data }),
    findUnique: byId(() => db.shopping),
    update: ({ where, data }: { where: { id: string }; data: Row }) =>
      Object.assign(byId(() => db.shopping)({ where })!, data),
  },
};

vi.mock("@/server/db/prisma", () => ({ getPrismaClient: () => fake }));
vi.mock("@/server/db/row-locks", () => ({
  lockSessionRow: async () => undefined,
  lockUserRow: async () => undefined,
  lockUserRows: async () => undefined,
  lockVehicleRow: async () => undefined,
  lockVehicleAccessRow: async () => undefined,
}));

const {
  closeShoppingItem,
  createPart,
  createPurchase,
  createShoppingItem,
  recordInstallation,
  recordOperation,
  reverseOperation,
  setPartFit,
  updatePart,
  voidInstallation,
  voidPurchase,
} = await import("@/server/inventory/inventory-management");

// ---------------------------------------------------------------- setup

const FUTURE = new Date("2099-01-01T00:00:00Z");
const admin = {
  userId: "admin",
  sessionId: "sadmin",
  ipAddress: null,
  userAgent: null,
};
const member = {
  userId: "member",
  sessionId: "smember",
  ipAddress: null,
  userAgent: null,
};
const outsider = {
  userId: "outsider",
  sessionId: "soutsider",
  ipAddress: null,
  userAgent: null,
};

function seed() {
  db = empty();
  transactionCount = 0;
  for (const [id, role] of [
    ["admin", "SUPER_ADMIN"],
    ["member", "FAMILY_MEMBER"],
    ["outsider", "FAMILY_MEMBER"],
  ] as const) {
    db.users.push({ id, role, status: "ACTIVE", mustChangePassword: false });
    db.sessions.push({
      id: `s${id}`,
      userId: id,
      revokedAt: null,
      expiresAt: FUTURE,
    });
  }
  db.vehicles.push(
    { id: "veha", name: "测试车 A", status: "ACTIVE" },
    { id: "vehb", name: "测试车 B", status: "ACTIVE" },
    { id: "vehold", name: "已归档车", status: "ARCHIVED" },
  );
  db.access.push(
    { vehicleId: "veha", userId: "member" },
    { vehicleId: "vehold", userId: "member" },
    { vehicleId: "vehb", userId: "outsider" },
  );
  db.attachments.push(
    { id: "atta", vehicleId: "veha", status: "ACTIVE" },
    { id: "attb", vehicleId: "vehb", status: "ACTIVE" },
  );
}

async function newPart(name = "机油", stockUnit = "升") {
  const { partId } = await createPart(member, {
    fields: partFieldsSchema.parse({
      name,
      category: "FLUID",
      stockUnit,
      quality: "OEM",
    }),
  });
  return partId;
}

function purchaseInput(
  partId: string,
  overrides: Record<string, unknown> = {},
) {
  return createPurchaseSchema.parse({
    idempotencyKey: randomUUID(),
    channel: "JD",
    purchasedOn: "2026-12-01",
    condition: "NEW",
    lines: [
      {
        partId,
        purchaseQuantity: "2",
        purchaseUnit: "瓶",
        unitsPerPurchaseUnit: "4",
        lineTotal: "200",
      },
    ],
    ...overrides,
  });
}

function op(input: Record<string, unknown>) {
  return operationSchema.parse({
    idempotencyKey: randomUUID(),
    occurredOn: "2026-12-05",
    ...input,
  });
}

const onHand = (partId: string) =>
  db.batches
    .filter((batch) => batch.partId === partId)
    .map((batch) => q(batch.onHand));

beforeEach(seed);

// ---------------------------------------------------------------- tests

describe("M7 purchases", () => {
  it("receives each line as a batch with landed cost and a RECEIVE movement", async () => {
    const oil = await newPart();
    const filter = await newPart("机滤", "个");
    const { purchaseId, replayed } = await createPurchase(
      member,
      purchaseInput(oil, {
        shippingFee: "10",
        lines: [
          {
            partId: oil,
            purchaseQuantity: "2",
            purchaseUnit: "瓶",
            unitsPerPurchaseUnit: "4",
            lineTotal: "180",
          },
          {
            partId: filter,
            purchaseQuantity: "1",
            purchaseUnit: "个",
            lineTotal: "20",
          },
        ],
      }),
    );

    expect(replayed).toBe(false);
    expect(db.purchases).toHaveLength(1);
    expect(onHand(oil)).toEqual(["8.000"]);
    expect(onHand(filter)).toEqual(["1.000"]);
    // 180 + 9 shipping over 8 L; 20 + 1 shipping over 1.
    expect(db.batches.map((batch) => batch.unitCost)).toEqual([
      "23.6250",
      "21.0000",
    ]);
    expect(
      db.operations.filter((operation) => operation.kind === "RECEIVE"),
    ).toHaveLength(2);
    expect(db.audit.at(-1)).toMatchObject({
      action: "PART_PURCHASE_CREATED",
      targetId: purchaseId,
    });
  });

  it("replays the same submission once and refuses a changed one", async () => {
    const oil = await newPart();
    const input = purchaseInput(oil);
    const first = await createPurchase(member, input);
    const again = await createPurchase(member, input);

    expect(again).toEqual({ purchaseId: first.purchaseId, replayed: true });
    expect(db.purchases).toHaveLength(1);
    expect(onHand(oil)).toEqual(["8.000"]);

    await expect(
      createPurchase(member, { ...input, notes: "改了内容" }),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("two concurrent identical submissions record one purchase", async () => {
    const oil = await newPart();
    const input = purchaseInput(oil);
    const results = await Promise.all([
      createPurchase(member, input),
      createPurchase(member, input),
    ]);

    expect(new Set(results.map((result) => result.purchaseId)).size).toBe(1);
    expect(results.filter((result) => result.replayed)).toHaveLength(1);
    expect(db.purchases).toHaveLength(1);
    expect(db.batches).toHaveLength(1);
  });

  it("checks the vehicle ACL and voucher ownership; nothing is left behind", async () => {
    const oil = await newPart();

    await expect(
      createPurchase(member, purchaseInput(oil, { vehicleId: "vehb" })),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
    await expect(
      createPurchase(
        member,
        purchaseInput(oil, { vehicleId: "veha", voucherAttachmentId: "attb" }),
      ),
    ).rejects.toMatchObject({ code: "ATTACHMENT_NOT_USABLE" });
    await expect(
      createPurchase(member, purchaseInput(oil, { vehicleId: "vehold" })),
    ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });

    expect(db.purchases).toHaveLength(0);
    expect(db.batches).toHaveLength(0);

    await createPurchase(
      member,
      purchaseInput(oil, { vehicleId: "veha", voucherAttachmentId: "atta" }),
    );
    expect(db.purchases).toHaveLength(1);
  });

  it("refuses archived parts", async () => {
    const oil = await newPart();
    const part = db.parts[0]!;
    await updatePart(member, oil, {
      fields: partFieldsSchema.parse({ ...part, lowStockThreshold: null }),
      isArchived: true,
    });
    await expect(
      createPurchase(member, purchaseInput(oil)),
    ).rejects.toMatchObject({ code: "PART_ARCHIVED" });
  });

  it("only a super admin voids, and only while the stock is untouched", async () => {
    const oil = await newPart();
    const { purchaseId } = await createPurchase(member, purchaseInput(oil));

    await expect(
      voidPurchase(member, purchaseId, "录错"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    await recordOperation(member, oil, op({ kind: "ISSUE", quantity: "1" }));
    await expect(voidPurchase(admin, purchaseId, "录错")).rejects.toMatchObject(
      {
        code: "PURCHASE_IN_USE",
      },
    );

    const second = await createPurchase(member, purchaseInput(oil));
    await voidPurchase(admin, second.purchaseId, "重复录入");
    expect(db.purchases[1]).toMatchObject({
      status: "VOIDED",
      voidReason: "重复录入",
    });
    expect(onHand(oil)).toEqual(["7.000", "0.000"]);
    await expect(
      voidPurchase(admin, second.purchaseId, "再来一次"),
    ).rejects.toMatchObject({ code: "ALREADY_VOIDED" });
  });
});

describe("M7 stock operations", () => {
  async function stocked() {
    const oil = await newPart();
    await createPurchase(
      member,
      purchaseInput(oil, { purchasedOn: "2026-11-01" }),
    );
    await createPurchase(
      member,
      purchaseInput(oil, {
        purchasedOn: "2026-12-01",
        lines: [
          {
            partId: oil,
            purchaseQuantity: "1",
            purchaseUnit: "瓶",
            unitsPerPurchaseUnit: "4",
            lineTotal: "120",
          },
        ],
      }),
    );
    return oil;
  }

  it("issues FIFO across batches and refuses more than on hand", async () => {
    const oil = await stocked();
    await recordOperation(
      member,
      oil,
      op({
        kind: "ISSUE",
        quantity: "9.5",
        vehicleId: "veha",
        odometerKm: "12000",
      }),
    );
    expect(onHand(oil)).toEqual(["0.000", "2.500"]);

    await expect(
      recordOperation(member, oil, op({ kind: "ISSUE", quantity: "2.501" })),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect(onHand(oil)).toEqual(["0.000", "2.500"]);
  });

  it("concurrent issues of the last unit: exactly one succeeds", async () => {
    const filter = await newPart("机滤", "个");
    await createPurchase(
      member,
      purchaseInput(filter, {
        lines: [
          {
            partId: filter,
            purchaseQuantity: "1",
            purchaseUnit: "个",
            lineTotal: "30",
          },
        ],
      }),
    );

    const results = await Promise.allSettled([
      recordOperation(member, filter, op({ kind: "ISSUE", quantity: "1" })),
      recordOperation(admin, filter, op({ kind: "ISSUE", quantity: "1" })),
    ]);

    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    const failed = results.find((result) => result.status === "rejected");
    expect((failed as PromiseRejectedResult).reason).toMatchObject({
      code: "INSUFFICIENT_STOCK",
    });
    expect(onHand(filter)).toEqual(["0.000"]);
  });

  it("the same issue submitted twice at once is recorded once", async () => {
    const oil = await stocked();
    const input = op({ kind: "ISSUE", quantity: "1" });
    const results = await Promise.all([
      recordOperation(member, oil, input),
      recordOperation(member, oil, input),
    ]);

    expect(results[0]!.operationId).toBe(results[1]!.operationId);
    expect(results.filter((result) => result.replayed)).toHaveLength(1);
    expect(
      db.operations.filter((operation) => operation.kind === "ISSUE"),
    ).toHaveLength(1);
    expect(onHand(oil)).toEqual(["7.000", "4.000"]);

    await expect(
      recordOperation(
        member,
        oil,
        op({
          kind: "ISSUE",
          quantity: "2",
          idempotencyKey: input.idempotencyKey,
        }),
      ),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("issuing to a vehicle needs access to it", async () => {
    const oil = await stocked();
    await expect(
      recordOperation(
        member,
        oil,
        op({ kind: "ISSUE", quantity: "1", vehicleId: "vehb" }),
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
    await expect(
      recordOperation(
        member,
        oil,
        op({ kind: "ISSUE", quantity: "1", vehicleId: "vehold" }),
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_ARCHIVED" });
    expect(
      db.operations.filter((operation) => operation.kind === "ISSUE"),
    ).toHaveLength(0);
  });

  it("partial returns from use go back to the issued batches, never more than issued", async () => {
    const oil = await stocked();
    const { operationId } = await recordOperation(
      member,
      oil,
      op({ kind: "ISSUE", quantity: "9", vehicleId: "veha" }),
    );
    expect(onHand(oil)).toEqual(["0.000", "3.000"]);

    await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_FROM_USE",
        quantity: "0.5",
        sourceOperationId: operationId,
      }),
    );
    // Most recently used batch first.
    expect(onHand(oil)).toEqual(["0.000", "3.500"]);

    await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_FROM_USE",
        quantity: "1",
        sourceOperationId: operationId,
      }),
    );
    expect(onHand(oil)).toEqual(["0.500", "4.000"]);

    await expect(
      recordOperation(
        member,
        oil,
        op({
          kind: "RETURN_FROM_USE",
          quantity: "7.501",
          sourceOperationId: operationId,
        }),
      ),
    ).rejects.toMatchObject({ code: "RETURN_EXCEEDS_ISSUE" });

    // The issue's vehicle decides who may return it.
    await expect(
      recordOperation(
        outsider,
        oil,
        op({
          kind: "RETURN_FROM_USE",
          quantity: "1",
          sourceOperationId: operationId,
        }),
      ),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
  });

  it("partial return to seller keeps the refund and the rest of the batch", async () => {
    const oil = await stocked();
    const batchId = String(db.batches[0]!.id);
    await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_TO_SELLER",
        quantity: "3",
        batchId,
        refundAmount: "75",
        reason: "多买了",
      }),
    );
    expect(onHand(oil)).toEqual(["5.000", "4.000"]);
    const ret = db.operations.find(
      (operation) => operation.kind === "RETURN_TO_SELLER",
    )!;
    expect(ret).toMatchObject({
      refundAmount: "75.00",
      purchaseId: db.purchases[0]!.id,
    });

    await expect(
      recordOperation(
        member,
        oil,
        op({ kind: "RETURN_TO_SELLER", quantity: "5.001", batchId }),
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
  });

  it("returns to seller only from purchased batches of active purchases", async () => {
    const oil = await newPart();
    await recordOperation(
      admin,
      oil,
      op({ kind: "OPENING", quantity: "2", condition: "USED" }),
    );
    await expect(
      recordOperation(
        member,
        oil,
        op({
          kind: "RETURN_TO_SELLER",
          quantity: "1",
          batchId: String(db.batches[0]!.id),
        }),
      ),
    ).rejects.toMatchObject({ code: "BATCH_NOT_USABLE" });
  });

  it("opening a package is once per batch; scrap needs stock", async () => {
    const oil = await stocked();
    const batchId = String(db.batches[0]!.id);
    await recordOperation(member, oil, op({ kind: "OPEN_PACKAGE", batchId }));
    expect(db.batches[0]!.openedOn).not.toBeNull();
    await expect(
      recordOperation(member, oil, op({ kind: "OPEN_PACKAGE", batchId })),
    ).rejects.toMatchObject({ code: "ALREADY_OPENED" });

    await recordOperation(
      member,
      oil,
      op({ kind: "SCRAP", quantity: "1", reason: "过期" }),
    );
    expect(onHand(oil)).toEqual(["7.000", "4.000"]);
  });

  it("count adjustments and opening stock are super-admin only", async () => {
    const oil = await stocked();
    const batchId = String(db.batches[0]!.id);
    const adjust = {
      kind: "COUNT_ADJUST",
      batchId,
      countedQuantity: "6.5",
      reason: "盘点",
    };

    await expect(
      recordOperation(member, oil, op(adjust)),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      recordOperation(
        member,
        oil,
        op({ kind: "OPENING", quantity: "1", condition: "NEW" }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await recordOperation(admin, oil, op(adjust));
    expect(onHand(oil)).toEqual(["6.500", "4.000"]);
    await expect(recordOperation(admin, oil, op(adjust))).rejects.toMatchObject(
      {
        code: "NO_CHANGES",
      },
    );

    await recordOperation(
      admin,
      oil,
      op({
        kind: "OPENING",
        quantity: "1.5",
        condition: "NEW",
        unitCost: "20",
      }),
    );
    expect(onHand(oil)).toHaveLength(3);
    expect(db.batches.at(-1)).toMatchObject({
      quantityReceived: "1.500",
      onHand: "1.500",
      unitCost: "20.0000",
    });
    expect(db.batches.at(-1)!.purchaseLineId ?? null).toBeNull();
  });

  it("a failed operation leaves no partial rows behind", async () => {
    const oil = await stocked();
    const before = {
      operations: db.operations.length,
      movements: db.movements.length,
      audit: db.audit.length,
    };
    await expect(
      recordOperation(
        member,
        oil,
        op({ kind: "SCRAP", quantity: "99", reason: "x" }),
      ),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_STOCK" });
    expect({
      operations: db.operations.length,
      movements: db.movements.length,
      audit: db.audit.length,
    }).toEqual(before);
  });
});

describe("M7 reversal", () => {
  async function withIssue() {
    const oil = await newPart();
    await createPurchase(member, purchaseInput(oil));
    const { operationId } = await recordOperation(
      member,
      oil,
      op({ kind: "ISSUE", quantity: "3", vehicleId: "veha" }),
    );
    return { oil, issueId: operationId };
  }

  const reverse = (operationId: string, actor = admin, key = randomUUID()) =>
    reverseOperation(actor, operationId, {
      idempotencyKey: key,
      reason: "录错了",
    });

  it("is super-admin only, compensates the movements and happens once", async () => {
    const { oil, issueId } = await withIssue();
    await expect(reverse(issueId, member)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });

    const key = randomUUID();
    const first = await reverse(issueId, admin, key);
    expect(onHand(oil)).toEqual(["8.000"]);
    expect(await reverse(issueId, admin, key)).toEqual({
      operationId: first.operationId,
      replayed: true,
    });
    await expect(reverse(issueId)).rejects.toMatchObject({
      code: "ALREADY_REVERSED",
    });
    expect(db.operations.find((row) => row.id === issueId)).toMatchObject({
      kind: "ISSUE",
    });
  });

  it("refuses receipts, void entries and reversals", async () => {
    const { issueId } = await withIssue();
    const receive = db.operations.find((row) => row.kind === "RECEIVE")!;
    await expect(reverse(String(receive.id))).rejects.toMatchObject({
      code: "NOT_REVERSIBLE",
    });
    const { operationId } = await reverse(issueId);
    await expect(reverse(operationId)).rejects.toMatchObject({
      code: "NOT_REVERSIBLE",
    });
  });

  it("an issue with live returns or installations cannot be reversed", async () => {
    const { oil, issueId } = await withIssue();
    const ret = await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_FROM_USE",
        quantity: "1",
        sourceOperationId: issueId,
      }),
    );
    await expect(reverse(issueId)).rejects.toMatchObject({
      code: "HAS_DEPENDENTS",
    });

    await reverse(ret.operationId);
    expect(onHand(oil)).toEqual(["5.000"]);

    const { installationId } = await recordInstallation(member, oil, {
      vehicleId: "veha",
      action: "INSTALL",
      performedOn: "2026-12-05",
      odometerKm: null,
      position: null,
      operationId: issueId,
      notes: null,
    });
    await expect(reverse(issueId)).rejects.toMatchObject({
      code: "HAS_DEPENDENTS",
    });

    await voidInstallation(admin, installationId, "装错车");
    await reverse(issueId);
    expect(onHand(oil)).toEqual(["8.000"]);
  });

  it("a reversed return no longer counts against the issue", async () => {
    const { oil, issueId } = await withIssue();
    const ret = await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_FROM_USE",
        quantity: "3",
        sourceOperationId: issueId,
      }),
    );
    await reverse(ret.operationId);
    await recordOperation(
      member,
      oil,
      op({
        kind: "RETURN_FROM_USE",
        quantity: "3",
        sourceOperationId: issueId,
      }),
    );
    expect(onHand(oil)).toEqual(["8.000"]);
  });

  it("refuses a reversal that would make stock negative", async () => {
    const oil = await newPart();
    const batch = await createPurchase(member, purchaseInput(oil));
    expect(batch.replayed).toBe(false);
    const batchId = String(db.batches[0]!.id);
    const up = await recordOperation(
      admin,
      oil,
      op({
        kind: "COUNT_ADJUST",
        batchId,
        countedQuantity: "10",
        reason: "多数了",
      }),
    );
    await recordOperation(member, oil, op({ kind: "ISSUE", quantity: "9" }));
    await expect(reverse(up.operationId)).rejects.toMatchObject({
      code: "INSUFFICIENT_STOCK",
    });
    expect(onHand(oil)).toEqual(["1.000"]);
  });
});

describe("M7 fits, installations and shopping list", () => {
  it("fits are appended per vehicle, need access, and skip no-op repeats", async () => {
    const oil = await newPart();
    const fit = {
      vehicleId: "veha",
      status: "CONFIRMED" as const,
      evidence: "手册",
    };
    await setPartFit(member, oil, fit);
    await expect(setPartFit(member, oil, fit)).rejects.toMatchObject({
      code: "NO_CHANGES",
    });
    await setPartFit(member, oil, { ...fit, status: "INCOMPATIBLE" });
    expect(db.fits).toHaveLength(2);
    await expect(
      setPartFit(member, oil, { ...fit, vehicleId: "vehb" }),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });
  });

  it("installations link only to an unreversed issue for the same vehicle", async () => {
    const oil = await newPart();
    await createPurchase(member, purchaseInput(oil));
    const issue = await recordOperation(
      member,
      oil,
      op({ kind: "ISSUE", quantity: "1", vehicleId: "veha" }),
    );
    const base = {
      action: "INSTALL" as const,
      performedOn: "2026-12-05",
      odometerKm: null,
      position: "发动机",
      notes: null,
    };

    await expect(
      recordInstallation(admin, oil, {
        ...base,
        vehicleId: "vehb",
        operationId: issue.operationId,
      }),
    ).rejects.toMatchObject({ code: "SOURCE_NOT_USABLE" });
    await expect(
      recordInstallation(member, oil, {
        ...base,
        vehicleId: "vehb",
        operationId: null,
      }),
    ).rejects.toMatchObject({ code: "VEHICLE_NOT_FOUND" });

    const { installationId } = await recordInstallation(member, oil, {
      ...base,
      vehicleId: "veha",
      operationId: issue.operationId,
    });
    await expect(
      voidInstallation(member, installationId, "x"),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await voidInstallation(admin, installationId, "录错");
    await expect(
      voidInstallation(admin, installationId, "x"),
    ).rejects.toMatchObject({
      code: "ALREADY_VOIDED",
    });
  });

  it("shopping items close once", async () => {
    const oil = await newPart();
    const { itemId } = await createShoppingItem(member, {
      partId: oil,
      name: null,
      quantity: "2.000",
      notes: null,
    });
    expect(db.shopping[0]).toMatchObject({ name: "机油", status: "OPEN" });
    await closeShoppingItem(member, itemId, "PURCHASED");
    await expect(
      closeShoppingItem(member, itemId, "CANCELLED"),
    ).rejects.toMatchObject({
      code: "ALREADY_CLOSED",
    });
  });

  it("part edits record changed fields and refuse no-op saves", async () => {
    const oil = await newPart();
    const fields = partFieldsSchema.parse({
      ...db.parts[0]!,
      lowStockThreshold: null,
    });
    await expect(
      updatePart(member, oil, { fields, isArchived: false }),
    ).rejects.toMatchObject({ code: "NO_CHANGES" });
    await updatePart(member, oil, {
      fields: { ...fields, lowStockThreshold: "4.000", brand: "测试牌" },
      isArchived: false,
    });
    expect(db.audit.at(-1)).toMatchObject({
      action: "PART_CHANGED",
      metadata: { changedFields: ["brand", "lowStockThreshold"] },
    });
  });

  it("a revoked session or disabled user cannot write", async () => {
    db.sessions.find((session) => session.id === "smember")!.revokedAt =
      new Date();
    await expect(newPart()).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    db.sessions.find((session) => session.id === "smember")!.revokedAt = null;
    db.users.find((user) => user.id === "member")!.status = "DISABLED";
    await expect(newPart()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(transactionCount).toBe(2);
  });
});
