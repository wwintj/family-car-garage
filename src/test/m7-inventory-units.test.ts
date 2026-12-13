import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  DecimalFormatError,
  addDecimal,
  allocateFifo,
  compareDecimal,
  formatQuantity,
  isSafeProductUrl,
  landedUnitCosts,
  normalizeDecimal,
  stockQuantityOf,
  stockValue,
  subtractDecimal,
  sumQuantities,
  toUnits,
} from "@/lib/inventory-math";
import {
  ADMIN_OPERATION_KINDS,
  MEMBER_OPERATION_KINDS,
  REVERSIBLE_OPERATION_KINDS,
} from "@/lib/inventory-types";
import {
  createPurchaseSchema,
  createShoppingItemSchema,
  fitSchema,
  idempotencyKeySchema,
  operationSchema,
  partFieldsSchema,
} from "@/server/inventory/inventory-validation";

/** Synthetic data only: no real vehicles, plates or people. */

function readSource(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const KEY = "3f2a8c1e-9b4d-4e6f-8a1b-2c3d4e5f6a7b";

const purchase = (overrides: Record<string, unknown> = {}) => ({
  idempotencyKey: KEY,
  channel: "TAOBAO",
  purchasedOn: "2026-12-01",
  condition: "NEW",
  lines: [
    {
      partId: "part1",
      purchaseQuantity: "2",
      purchaseUnit: "瓶",
      unitsPerPurchaseUnit: "4",
      lineTotal: "200",
    },
  ],
  ...overrides,
});

describe("M7 exact decimal math", () => {
  it("parses and prints scaled integers without floats", () => {
    expect(toUnits("12.5", 3)).toBe(BigInt(12500));
    expect(toUnits("-0.001", 3)).toBe(BigInt(-1));
    expect(normalizeDecimal("1.10", 3)).toBe("1.100");
    expect(normalizeDecimal("7", 2)).toBe("7.00");
    expect(addDecimal("0.1", "0.2", 3)).toBe("0.300");
    expect(subtractDecimal("1", "1.5", 3)).toBe("-0.500");
    expect(compareDecimal("2.000", "2", 3)).toBe(0);
    expect(sumQuantities(["0.1", "0.2", "0.3"])).toBe("0.600");
  });

  it("refuses malformed numbers and extra decimals", () => {
    for (const value of ["1e3", "", "abc", "1.2.3", "0x10", " - 1"]) {
      expect(() => toUnits(value, 3), value).toThrow(DecimalFormatError);
    }
    expect(() => toUnits("0.0001", 3)).toThrow(DecimalFormatError);
    // Trailing zeros beyond the scale are not lost digits.
    expect(toUnits("1.50000", 3)).toBe(BigInt(1500));
  });

  it("converts purchase units exactly or refuses", () => {
    expect(stockQuantityOf("2", "4")).toBe("8.000");
    expect(stockQuantityOf("3", "0.5")).toBe("1.500");
    expect(stockQuantityOf("0.5", "0.25")).toBe("0.125");
    expect(() => stockQuantityOf("1", "0.0005")).toThrow(DecimalFormatError);
    expect(() => stockQuantityOf("0.001", "0.5")).toThrow(DecimalFormatError);
  });

  it("splits shipping by price with largest remainder, in exact cents", () => {
    const costs = landedUnitCosts(
      [
        { lineTotal: "10.00", stockQuantity: "3" },
        { lineTotal: "10.00", stockQuantity: "3" },
        { lineTotal: "10.00", stockQuantity: "3" },
      ],
      "1.00",
    );
    expect(costs.map((cost) => cost.shippingShare)).toEqual([
      "0.34",
      "0.33",
      "0.33",
    ]);
    // 10.34 / 3 = 3.44666.. -> 3.4467 (half up)
    expect(costs[0]!.unitCost).toBe("3.4467");
    expect(costs[1]!.unitCost).toBe("3.4433");

    const weighted = landedUnitCosts(
      [
        { lineTotal: "90", stockQuantity: "1" },
        { lineTotal: "10", stockQuantity: "1" },
      ],
      "10",
    );
    expect(weighted.map((cost) => cost.shippingShare)).toEqual([
      "9.00",
      "1.00",
    ]);
    expect(weighted.map((cost) => cost.unitCost)).toEqual([
      "99.0000",
      "11.0000",
    ]);
  });

  it("shares shipping equally when every line is free; none without shipping", () => {
    const free = landedUnitCosts(
      [
        { lineTotal: "0", stockQuantity: "1" },
        { lineTotal: "0", stockQuantity: "2" },
      ],
      "5",
    );
    expect(free.map((cost) => cost.shippingShare)).toEqual(["2.50", "2.50"]);
    expect(free[1]!.unitCost).toBe("1.2500");

    const none = landedUnitCosts(
      [{ lineTotal: "45.6", stockQuantity: "4" }],
      null,
    );
    expect(none[0]).toEqual({ shippingShare: "0.00", unitCost: "11.4000" });
  });

  it("allocates FIFO across batches, skipping empty ones, never partially", () => {
    const batches = [
      { id: "a", onHand: "0.000" },
      { id: "b", onHand: "1.500" },
      { id: "c", onHand: "4.000" },
    ];
    expect(allocateFifo(batches, "2")).toEqual([
      { batchId: "b", quantity: "1.500" },
      { batchId: "c", quantity: "0.500" },
    ]);
    expect(allocateFifo(batches, "5.5")).toHaveLength(2);
    expect(allocateFifo(batches, "5.501")).toBeNull();
    expect(allocateFifo(batches, "0")).toBeNull();
  });

  it("values stock and formats quantities for display", () => {
    expect(stockValue("3.000", "3.4467")).toBe("10.34");
    expect(formatQuantity("4.000")).toBe("4");
    expect(formatQuantity("100")).toBe("100");
    expect(formatQuantity("0.250")).toBe("0.25");
    expect(formatQuantity("0")).toBe("0");
  });

  it("accepts only plain http(s) product links", () => {
    expect(isSafeProductUrl("https://item.example.com/123?id=4")).toBe(true);
    expect(isSafeProductUrl("http://shop.example.cn/a")).toBe(true);
    for (const bad of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "https://user:pass@example.com/",
      "ftp://example.com/",
      "not a url",
      `https://example.com/${"a".repeat(2048)}`,
    ]) {
      expect(isSafeProductUrl(bad), bad).toBe(false);
    }
  });
});

describe("M7 validation", () => {
  it("normalises part fields and the low-stock threshold", () => {
    const parsed = partFieldsSchema.parse({
      name: " 机油滤芯 ",
      category: "PART",
      stockUnit: "个",
      quality: "OEM",
      lowStockThreshold: "2",
    });
    expect(parsed.name).toBe("机油滤芯");
    expect(parsed.lowStockThreshold).toBe("2.000");
    expect(parsed.brand).toBeNull();
    expect(
      partFieldsSchema.safeParse({ ...parsed, lowStockThreshold: "-1" })
        .success,
    ).toBe(false);
  });

  it("a confirmed fit needs evidence", () => {
    expect(
      fitSchema.safeParse({ vehicleId: "veh1", status: "CONFIRMED" }).success,
    ).toBe(false);
    expect(
      fitSchema.safeParse({
        vehicleId: "veh1",
        status: "CONFIRMED",
        evidence: "手册第 12 页，OEM 编号一致",
      }).success,
    ).toBe(true);
    expect(
      fitSchema.safeParse({ vehicleId: "veh1", status: "UNCONFIRMED" }).success,
    ).toBe(true);
  });

  it("computes stock quantity per purchase line and rejects inexact factors", () => {
    const parsed = createPurchaseSchema.parse(purchase());
    expect(parsed.lines[0]!.stockQuantity).toBe("8.000");
    expect(parsed.lines[0]!.lineTotal).toBe("200.00");

    const inexact = createPurchaseSchema.safeParse(
      purchase({
        lines: [
          {
            partId: "part1",
            purchaseQuantity: "0.001",
            purchaseUnit: "瓶",
            unitsPerPurchaseUnit: "0.5",
            lineTotal: "1",
          },
        ],
      }),
    );
    expect(inexact.success).toBe(false);
  });

  it("checks purchase dates, links, vouchers and line limits", () => {
    expect(
      createPurchaseSchema.safeParse(purchase({ paidOn: "2026-11-30" }))
        .success,
    ).toBe(false);
    expect(
      createPurchaseSchema.safeParse(
        purchase({ productUrl: "javascript:alert(1)" }),
      ).success,
    ).toBe(false);
    expect(
      createPurchaseSchema.safeParse(purchase({ voucherAttachmentId: "att1" }))
        .success,
    ).toBe(false);
    expect(
      createPurchaseSchema.safeParse(purchase({ lines: [] })).success,
    ).toBe(false);
    expect(
      createPurchaseSchema.safeParse(purchase({ idempotencyKey: "abc" }))
        .success,
    ).toBe(false);
    expect(
      createPurchaseSchema.safeParse(purchase({ shippingFee: "1.001" }))
        .success,
    ).toBe(false);
  });

  it("lower-cases idempotency keys", () => {
    expect(idempotencyKeySchema.parse(KEY.toUpperCase())).toBe(KEY);
  });

  it("operations validate by kind", () => {
    const base = { idempotencyKey: KEY, occurredOn: "2026-12-02" };
    expect(
      operationSchema.safeParse({ ...base, kind: "ISSUE", quantity: "0" })
        .success,
    ).toBe(false);
    expect(
      operationSchema.safeParse({ ...base, kind: "ISSUE", quantity: "1.25" })
        .success,
    ).toBe(true);
    expect(
      operationSchema.safeParse({ ...base, kind: "SCRAP", quantity: "1" })
        .success,
    ).toBe(false);
    expect(
      operationSchema.safeParse({
        ...base,
        kind: "COUNT_ADJUST",
        batchId: "b1",
        countedQuantity: "0",
        reason: "盘点",
      }).success,
    ).toBe(true);
    expect(
      operationSchema.safeParse({ ...base, kind: "VOID_PURCHASE" }).success,
    ).toBe(false);
    expect(
      operationSchema.safeParse({ ...base, kind: "REVERSAL" }).success,
    ).toBe(false);
    const opening = operationSchema.parse({
      ...base,
      kind: "OPENING",
      quantity: "3",
      condition: "NEW",
    });
    expect(opening.kind === "OPENING" && opening.unitCost).toBeNull();
  });

  it("shopping items need a part or a name", () => {
    expect(createShoppingItemSchema.safeParse({}).success).toBe(false);
    expect(createShoppingItemSchema.safeParse({ name: "雨刮" }).success).toBe(
      true,
    );
  });

  it("member and admin operation kinds do not overlap", () => {
    for (const kind of ADMIN_OPERATION_KINDS) {
      expect(MEMBER_OPERATION_KINDS).not.toContain(kind);
    }
    expect(REVERSIBLE_OPERATION_KINDS).not.toContain("RECEIVE");
    expect(REVERSIBLE_OPERATION_KINDS).not.toContain("VOID_PURCHASE");
    expect(REVERSIBLE_OPERATION_KINDS).not.toContain("REVERSAL");
  });
});

describe("M7 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261215090000_parts_inventory/migration.sql",
  );

  it("leaves every earlier migration untouched, including M6", () => {
    const expected: Record<string, string> = {
      "20261213090000_maintenance_rules":
        "5eb05586e7ce69b716e0b97d0ff6639396516777bd616b2e62f2f001609368b4",
      "20261214090000_maintenance_reminders":
        "c17492c6d2d560db3952ae16b7993a27d664cf04d3f5310d8b1136997e491edc",
    };
    for (const [name, hash] of Object.entries(expected)) {
      const content = readSource(`prisma/migrations/${name}/migration.sql`);
      expect(createHash("sha256").update(content).digest("hex"), name).toBe(
        hash,
      );
    }
    expect(
      readdirSync("prisma/migrations").filter((name) => /^\d/.test(name)),
    ).toHaveLength(19); // M8–M14 appended work_orders, mods_warranty, energy_finance, copilot, notify_channels, obd_import
  });

  it("appends eight audit actions after the existing 41", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));

    expect(actions).toHaveLength(49);
    expect(actions?.slice(41)).toEqual([
      "PART_CHANGED",
      "PART_COMPATIBILITY_SET",
      "PART_PURCHASE_CREATED",
      "PART_PURCHASE_VOIDED",
      "INVENTORY_OPERATION_RECORDED",
      "INVENTORY_OPERATION_REVERSED",
      "PART_INSTALLATION_CHANGED",
      "PART_SHOPPING_LIST_CHANGED",
    ]);
  });

  it("creates nine InnoDB tables with the stock CHECK constraints", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(9);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(9);
    expect(migration).toContain(
      "CONSTRAINT `InventoryBatch_onHand_nonnegative` CHECK (`onHand` >= 0)",
    );
    expect(migration).toContain(
      "CONSTRAINT `InventoryBatch_quantityReceived_nonnegative` CHECK (`quantityReceived` >= 0)",
    );
    expect(migration).toMatch(/UNIQUE INDEX `PartPurchase_idempotencyKey_key`/);
    expect(migration).toMatch(
      /UNIQUE INDEX `InventoryOperation_idempotencyKey_key`/,
    );
    expect(migration).toMatch(
      /UNIQUE INDEX `InventoryOperation_reversesOperationId_key`/,
    );
    expect(migration).not.toMatch(/DROP (TABLE|COLUMN|INDEX)/);
  });

  it("protects the ledger with seventeen triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)].map(
      (match) => match[1],
    );
    expect(triggers).toHaveLength(17);
    for (const table of [
      "InventoryOperation",
      "InventoryMovement",
      "PartPurchaseLine",
      "PartCompatibility",
    ]) {
      expect(triggers).toContain(`${table}_prevent_update`);
      expect(triggers).toContain(`${table}_prevent_delete`);
    }
    for (const table of [
      "PartPurchase",
      "InventoryBatch",
      "PartInstallation",
      "PartShoppingItem",
    ]) {
      expect(triggers).toContain(`${table}_guard_update`);
      expect(triggers).toContain(`${table}_prevent_delete`);
    }
    expect(triggers).toContain("Part_prevent_delete");
  });

  it("adds schema lines without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");
    expect(schema).toContain(
      "  documents      Document[]\n  partFits       PartCompatibility[]\n",
    );
    expect(schema).toContain(
      "  partInstalls   PartInstallation[]\n  ruleDrafts     RuleDraft[]\n",
    );
  });
});

describe("M7 structure and isolation", () => {
  const routes: [string, boolean][] = [
    ["src/app/api/parts/route.ts", false],
    ["src/app/api/parts/[partId]/route.ts", false],
    ["src/app/api/parts/[partId]/fits/route.ts", false],
    ["src/app/api/parts/[partId]/operations/route.ts", false],
    ["src/app/api/parts/[partId]/batches/[batchId]/route.ts", false],
    ["src/app/api/parts/[partId]/installations/route.ts", false],
    ["src/app/api/part-purchases/route.ts", false],
    ["src/app/api/part-shopping-items/route.ts", false],
    ["src/app/api/part-shopping-items/[itemId]/route.ts", false],
    ["src/app/api/admin/part-purchases/[purchaseId]/void/route.ts", true],
    [
      "src/app/api/admin/inventory-operations/[operationId]/reverse/route.ts",
      true,
    ],
    [
      "src/app/api/admin/part-installations/[installationId]/void/route.ts",
      true,
    ],
  ];

  it("every route goes through the shared wrapper", () => {
    for (const [file, admin] of routes) {
      const source = readSource(file);
      expect(source, file).toContain("withInventoryRoute");
      expect(source, file).toContain(`adminOnly: ${admin}`);
      expect(source, file).not.toMatch(/getPrismaClient|\$queryRaw/);
    }
  });

  it("admin-only writes are enforced in the service, not just the route", () => {
    const management = readSource(
      "src/server/inventory/inventory-management.ts",
    );
    for (const name of [
      "voidPurchase",
      "reverseOperation",
      "voidInstallation",
    ]) {
      const body = management.slice(
        management.indexOf(`export async function ${name}`),
      );
      expect(body.slice(0, 1200), name).toMatch(/adminOnly: true/);
    }
    expect(management).toContain("ADMIN_OPERATION_KINDS");
  });

  it("stock writes lock the part row, then batches, at READ COMMITTED", () => {
    const actor = readSource("src/server/inventory/inventory-actor.ts");
    expect(actor).toContain("ReadCommitted");
    expect(actor).toContain(
      "FROM \\`Part\\` WHERE \\`id\\` = ${partId} FOR UPDATE",
    );
    expect(actor).toMatch(
      /ORDER BY \\`receivedOn\\` ASC, [^\n]*\n\s+FOR UPDATE/,
    );

    const management = readSource(
      "src/server/inventory/inventory-management.ts",
    );
    const record = management.slice(
      management.indexOf("export async function recordOperation"),
    );
    expect(record.indexOf("lockInventoryActor(")).toBeLessThan(
      record.indexOf("lockPartRow("),
    );
    expect(record.indexOf("lockPartRow(")).toBeLessThan(
      record.indexOf("lockPartBatches("),
    );
    expect(management).not.toMatch(/parseFloat|Number\(/);
  });

  it("core modules do not depend on the inventory", () => {
    for (const core of [
      "src/server/auth/current-user.ts",
      "src/server/knowledge/knowledge-actor.ts",
      "src/server/maintenance/maintenance-management.ts",
      "src/lib/maintenance-plan.ts",
      "src/server/reminders/reminder-job.ts",
    ]) {
      expect(readSource(core), core).not.toContain("inventory");
    }
    const math = readSource("src/lib/inventory-math.ts");
    expect(math).not.toMatch(/from "@\/server|prisma|node:/);
    expect(math).not.toMatch(/\d+n\b/);
  });

  it("pages are dynamic, return 404 for unknown parts and have no loading.tsx", () => {
    const detail = readSource("src/app/dashboard/parts/[partId]/page.tsx");
    expect(detail).toContain("notFound()");
    for (const file of [
      "src/app/dashboard/parts/page.tsx",
      "src/app/dashboard/parts/[partId]/page.tsx",
      "src/app/dashboard/parts/purchases/page.tsx",
      "src/app/dashboard/parts/shopping/page.tsx",
    ]) {
      const source = readSource(file);
      expect(source, file).toContain('export const dynamic = "force-dynamic"');
      expect(source, file).toContain("requireDashboardUser()");
    }
    for (const dir of [
      "src/app/dashboard/parts",
      "src/app/dashboard/parts/[partId]",
      "src/app/dashboard/parts/purchases",
      "src/app/dashboard/parts/shopping",
    ]) {
      expect(existsSync(path.join(dir, "loading.tsx")), dir).toBe(false);
    }
  });

  it("server components import only plain modules; links are never fetched", () => {
    const history = readSource(
      "src/components/reminders/parts-history-page.tsx",
    );
    expect(history).not.toContain('"use client"');
    expect(history).not.toContain("@/components/inventory/");
    expect(readSource("src/lib/inventory-types.ts")).not.toContain(
      '"use client"',
    );

    for (const file of [
      "src/server/inventory/inventory-management.ts",
      "src/server/inventory/inventory-queries.ts",
    ]) {
      expect(readSource(file), file).not.toMatch(/fetch\(|http\.get|axios/);
    }
    expect(
      readSource("src/components/inventory/inventory-shared.tsx"),
    ).toContain('rel="noopener noreferrer nofollow"');
  });

  it("queries hide vehicles the viewer cannot see", () => {
    const queries = readSource("src/server/inventory/inventory-queries.ts");
    expect(queries).toContain("knowledgeVehicleWhere(viewer)");
    expect(queries).toContain('kind: "hidden"');
  });

  it("navigation links the parts inventory", () => {
    expect(
      readSource("src/components/dashboard/dashboard-shell.tsx"),
    ).toContain('href: "/dashboard/parts"');
  });
});
