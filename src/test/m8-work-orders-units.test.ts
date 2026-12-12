import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  WORK_ORDER_MAX_ITEMS,
  WORK_ORDER_MAX_PAYLOAD_BYTES,
  consumptionCost,
  emptyWorkOrderPayload,
  suggestedCashTotal,
  type WorkOrderItemDraft,
  type WorkOrderPayload,
} from "@/lib/work-order-types";
import { WorkOrderError } from "@/server/work-orders/work-order-errors";
import { workOrderErrorResponse } from "@/server/work-orders/work-order-http";
import {
  correctInfoSchema,
  correctStockLineSchema,
  createDraftSchema,
  saveDraftSchema,
  submitDraftSchema,
  toSubmission,
  workOrderPayloadSchema,
} from "@/server/work-orders/work-order-validation";

/**
 * Pure rules, validation and structure of M8 work orders. The submit
 * transaction itself (rollback, locks, triggers, compensation) runs against
 * real MySQL in the isolated-database end-to-end check. Synthetic data only.
 */

const M7_MIGRATION_SHA256 =
  "c9e243b7101c1a3d14641820cca88287142e03a98e3e50642d9d512e6bd10bc9";

function readSource(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const item = (
  overrides: Partial<Record<keyof WorkOrderItemDraft, string | null>> = {},
): WorkOrderItemDraft =>
  ({
    category: "CONSUMABLE",
    name: "测试刹车油",
    quantity: "1",
    unit: "瓶",
    totalCost: "80",
    source: "SERVICE_PROVIDER",
    brand: null,
    modelNumber: null,
    partNumber: null,
    supplierName: null,
    purchaseUrl: null,
    notes: null,
    ...overrides,
  }) as WorkOrderItemDraft;

const payload = (
  overrides: Partial<WorkOrderPayload> = {},
): WorkOrderPayload => ({
  ...emptyWorkOrderPayload(),
  type: "MAINTENANCE",
  occurredAt: "2026-12-12T02:30:00.000Z",
  odometerKm: "35000",
  title: "常规保养",
  totalCost: "280",
  laborHours: "1.5",
  laborCost: "200",
  ...overrides,
});

describe("M8 cash and consumption rules", () => {
  it("suggests labour plus item costs, and reports unknown costs instead of 0", () => {
    expect(
      suggestedCashTotal({ laborCost: "200", items: [item(), item()] }),
    ).toEqual({ total: "360.00", unknownCount: 0 });
    expect(
      suggestedCashTotal({
        laborCost: "200",
        items: [item({ totalCost: null }), item({ totalCost: "abc" })],
      }),
    ).toEqual({ total: "200.00", unknownCount: 2 });
    expect(suggestedCashTotal({ laborCost: null, items: [] })).toEqual({
      total: null,
      unknownCount: 0,
    });
    expect(suggestedCashTotal({ laborCost: "x", items: [] })).toEqual({
      total: null,
      unknownCount: 1,
    });
  });

  it("values issued stock per movement in exact cents; unknown cost is not 0", () => {
    // 4 L at 50.00 + 0.5 L at 60.00 + 1 at 30.00 = 260.00
    expect(
      consumptionCost([
        { quantity: "4", unitCost: "50" },
        { quantity: "0.5", unitCost: "60" },
        { quantity: "1", unitCost: "30" },
      ]),
    ).toEqual({ total: "260.00", unknownCount: 0 });
    expect(
      consumptionCost([
        { quantity: "0.333", unitCost: "10" },
        { quantity: "2", unitCost: null },
      ]),
    ).toEqual({ total: "3.33", unknownCount: 1 });
  });

  it("keeps the math on BigInt without floats or 0n literals", () => {
    const source = readSource("src/lib/work-order-types.ts");
    expect(source).not.toContain('"use client"');
    expect(source).not.toMatch(/parseFloat|Number\(|\d+n\b/);
    expect(source).not.toMatch(/from "@\/server|prisma/);
  });
});

describe("M8 draft validation", () => {
  it("saves an unfinished draft leniently but rejects unknown fields", () => {
    const rough = payload({
      totalCost: null,
      occurredAt: null,
      items: [item({ quantity: "abc" })],
    });
    expect(workOrderPayloadSchema.safeParse(rough).success).toBe(true);
    expect(
      workOrderPayloadSchema.safeParse({ ...payload(), extra: 1 }).success,
    ).toBe(false);
    expect(
      workOrderPayloadSchema.safeParse(
        payload({
          items: Array.from({ length: WORK_ORDER_MAX_ITEMS + 1 }, () => item()),
        }),
      ).success,
    ).toBe(false);
    expect(WORK_ORDER_MAX_PAYLOAD_BYTES).toBe(65536);
  });

  it("request bodies need a positive integer revision", () => {
    expect(createDraftSchema.safeParse({}).success).toBe(true);
    expect(
      saveDraftSchema.safeParse({ revision: 1, payload: payload() }).success,
    ).toBe(true);
    for (const revision of [0, -1, 1.5, "1", null]) {
      expect(submitDraftSchema.safeParse({ revision }).success).toBe(false);
    }
  });

  it("submit checks every line and says where the problem is", () => {
    const result = toSubmission(
      payload({
        totalCost: null,
        items: [item({ quantity: "abc" })],
        stock: [
          {
            partId: "part1",
            quantity: "0",
            batchId: null,
            install: false,
            position: null,
            notes: null,
          },
        ],
        upkeep: [
          { ruleId: "rule1", kind: "REPLACE", notes: null },
          { ruleId: "rule1", kind: "INSPECT", notes: null },
        ],
      }),
    );
    expect(result.ok).toBe(false);
    const issues = result.ok ? [] : result.issues.join("\n");
    expect(issues).toContain("实付总额");
    expect(issues).toContain("明细第 1 行");
    expect(issues).toContain("库存领用第 1 行：数量须大于 0");
    expect(issues).toContain("保养项目第 2 项：同一规则只能记一次");
  });

  it("a complete order converts to exact values and a business date", () => {
    const result = toSubmission(
      payload({
        occurredAt: "2026-12-11T17:30:00.000Z", // 01:30 on the 12th in Shanghai
        items: [item()],
        stock: [
          {
            partId: "part1",
            quantity: "4.5",
            batchId: null,
            install: true,
            position: "发动机",
            notes: null,
          },
        ],
        upkeep: [{ ruleId: "rule1", kind: "REPLACE", notes: null }],
        attachmentIds: ["file1", "file1"],
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.performedOn).toBe("2026-12-12");
    expect(result.value.info).toEqual({
      orderNumber: null,
      laborHours: "1.50",
      laborCost: "200.00",
    });
    expect(result.value.stock[0]?.quantity).toBe("4.500");
    expect(result.value.attachmentIds).toEqual(["file1"]);
    expect(result.value.record.totalCost).toBe("280");
  });

  it("refuses bad labour hours and costs", () => {
    for (const laborHours of ["1.555", "-1", "10000"]) {
      const result = toSubmission(payload({ laborHours }));
      expect(result.ok, laborHours).toBe(false);
    }
    expect(toSubmission(payload({ laborCost: "1.234" })).ok).toBe(false);
    expect(
      toSubmission(payload({ laborCost: null, laborHours: null })).ok,
    ).toBe(true);
  });

  it("corrections need a reason; stock quantity may be 0 to cancel", () => {
    expect(
      correctStockLineSchema.safeParse({
        quantity: "0",
        batchId: null,
        correctionReason: "这次没换",
      }).success,
    ).toBe(true);
    expect(
      correctStockLineSchema.safeParse({
        quantity: "-1",
        batchId: null,
        correctionReason: "x",
      }).success,
    ).toBe(false);
    expect(
      correctStockLineSchema.safeParse({
        quantity: "1",
        batchId: null,
        correctionReason: "  ",
      }).success,
    ).toBe(false);
    expect(
      correctInfoSchema.safeParse({
        orderNumber: null,
        laborHours: "2",
        laborCost: null,
        correctionReason: "",
      }).success,
    ).toBe(false);
  });

  it("maps errors to status codes and keeps stock errors' own messages", async () => {
    const conflict = workOrderErrorResponse(
      new WorkOrderError("REVISION_CONFLICT"),
    );
    expect(conflict?.status).toBe(409);
    const invalid = workOrderErrorResponse(
      new WorkOrderError("INVALID", "请填写发生时间"),
    );
    expect(invalid?.status).toBe(400);
    expect(await invalid?.json()).toEqual({
      code: "INVALID",
      message: "工单内容不完整：请填写发生时间",
    });
    expect(
      workOrderErrorResponse(new WorkOrderError("PAYLOAD_TOO_LARGE"))?.status,
    ).toBe(413);
    expect(workOrderErrorResponse(new Error("boom"))).toBeNull();
  });
});

describe("M8 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261216090000_work_orders/migration.sql",
  );

  it("leaves the M7 migration untouched and appends one", () => {
    const content = readSource(
      "prisma/migrations/20261215090000_parts_inventory/migration.sql",
    );
    expect(createHash("sha256").update(content).digest("hex")).toBe(
      M7_MIGRATION_SHA256,
    );
    const names = readdirSync("prisma/migrations").filter((name) =>
      /^\d/.test(name),
    );
    expect(names).toContain("20261216090000_work_orders"); // M9 appended mods_warranty after it
  });

  it("appends three audit actions after the existing 49", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));
    expect(actions).toHaveLength(52);
    expect(actions?.slice(49)).toEqual([
      "WORK_ORDER_DRAFT_CHANGED",
      "WORK_ORDER_SUBMITTED",
      "WORK_ORDER_CORRECTED",
    ]);
  });

  it("creates four InnoDB tables with their CHECK constraints", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(4);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(4);
    for (const name of [
      "WorkOrderDraft_revision_positive",
      "WorkOrderVersion_laborHours_nonnegative",
      "WorkOrderVersion_laborCost_nonnegative",
      "WorkOrderVersion_correction_reason",
    ]) {
      expect(migration).toContain(`CONSTRAINT \`${name}\` CHECK`);
    }
    expect(migration).toMatch(
      /UNIQUE INDEX `WorkOrderDraft_serviceRecordId_key`/,
    );
    expect(migration).not.toMatch(/DROP (TABLE|COLUMN|INDEX)/);
  });

  it("protects drafts and order history with ten triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)].map(
      (match) => match[1],
    );
    expect(triggers).toHaveLength(10);
    for (const table of [
      "WorkOrderVersion",
      "WorkOrderPart",
      "WorkOrderFile",
    ]) {
      expect(triggers).toContain(`${table}_prevent_update`);
      expect(triggers).toContain(`${table}_prevent_delete`);
    }
    expect(triggers).toEqual(
      expect.arrayContaining([
        "WorkOrderDraft_prevent_delete",
        "WorkOrderDraft_guard_update",
        "WorkOrderDraft_guard_insert",
        "WorkOrderPart_guard_insert",
      ]),
    );
    expect(migration).toContain("NEW.`revision` <> OLD.`revision` + 1");
  });

  it("adds schema lines without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");
    expect(schema).toContain(
      "  partInstalls   PartInstallation[]\n  ruleDrafts     RuleDraft[]\n",
    );
    expect(schema).toContain("model WorkOrderDraft {");
    expect(schema).toContain("  orderPart");
  });
});

describe("M8 structure and isolation", () => {
  const routes: [string, boolean][] = [
    ["src/app/api/vehicles/[vehicleId]/work-order-drafts/route.ts", false],
    [
      "src/app/api/vehicles/[vehicleId]/work-order-drafts/[draftId]/route.ts",
      false,
    ],
    [
      "src/app/api/vehicles/[vehicleId]/work-order-drafts/[draftId]/submit/route.ts",
      false,
    ],
    [
      "src/app/api/vehicles/[vehicleId]/work-order-drafts/[draftId]/discard/route.ts",
      false,
    ],
    ["src/app/api/admin/work-orders/[recordId]/info/route.ts", true],
    ["src/app/api/admin/work-order-parts/[lineId]/correct/route.ts", true],
  ];
  const management = readSource(
    "src/server/work-orders/work-order-management.ts",
  );
  const body = (name: string) =>
    management.slice(management.indexOf(`export async function ${name}`));

  it("every route goes through the shared wrapper", () => {
    for (const [file, admin] of routes) {
      const source = readSource(file);
      expect(source, file).toContain("withWorkOrderRoute");
      expect(source, file).toContain(`adminOnly: ${admin}`);
      expect(source, file).not.toMatch(/getPrismaClient|\$queryRaw/);
    }
  });

  it("corrections are super-admin only in the service too", () => {
    for (const name of ["correctWorkOrderInfo", "correctWorkOrderStockLine"]) {
      expect(body(name).slice(0, 800), name).toMatch(/adminOnly: true/);
    }
    expect(body("discardWorkOrderDraft").slice(0, 1200)).toContain(
      'user.role !== "SUPER_ADMIN" && draft.createdByUserId !== user.id',
    );
  });

  it("submit runs in one READ COMMITTED transaction with a fixed lock order", () => {
    expect(management).toContain(
      "$transaction(run, INVENTORY_TRANSACTION_OPTIONS)",
    );
    const submit = body("submitWorkOrderDraft");
    const order = [
      "lockActor(",
      "lockDraftRow(",
      "toSubmission(",
      "lockPartRow(",
      "lockPartBatches(",
      "tx.serviceRecord.create(",
    ].map((needle) => submit.indexOf(needle));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(submit).toContain(".sort()");
    expect(submit).toContain('derivedKey("work-order", draftId');
    expect(management).toMatch(
      /FROM \\`WorkOrderDraft\\`\n\s+WHERE \\`id\\` = \$\{draftId\}\n\s+FOR UPDATE/,
    );
    // Money and quantities stay exact; Number() is only used for the revision counter.
    expect(management).not.toMatch(/parseFloat|\d+n\b/);
  });

  it("stock corrections reverse and re-issue in the same transaction", () => {
    const correct = body("correctWorkOrderStockLine");
    expect(correct).toContain("reverseLocked(");
    expect(correct).toContain("issueLocked(");
    expect(correct).toContain("LINE_REPLACED");
    expect(correct).toContain('"work-order-correction"');
  });

  it("existing services keep their entry points and only gain locked helpers", () => {
    const inventory = readSource(
      "src/server/inventory/inventory-management.ts",
    );
    expect(inventory).toContain("export async function issueLocked(");
    expect(inventory).toContain("export async function reverseLocked(");
    expect(inventory).toContain("export async function reverseOperation(");
    expect(
      readSource("src/server/maintenance/maintenance-management.ts"),
    ).toContain("export async function createEventLocked(");
    expect(
      readSource("src/server/service-items/service-item-management.ts"),
    ).toContain("export async function writeServiceItemLocked(");
    for (const core of [
      "src/server/auth/current-user.ts",
      "src/server/inventory/inventory-management.ts",
      "src/server/maintenance/maintenance-management.ts",
      "src/lib/maintenance-plan.ts",
    ]) {
      expect(readSource(core), core).not.toContain("work-order");
    }
  });

  it("the draft page is dynamic, 404s and has no loading.tsx", () => {
    const dir = "src/app/dashboard/vehicles/[vehicleId]/work-orders/[draftId]";
    const page = readSource(`${dir}/page.tsx`);
    expect(page).toContain('export const dynamic = "force-dynamic"');
    expect(page).toContain("requireDashboardUser()");
    expect(page).toContain("notFound()");
    expect(existsSync(path.join(dir, "loading.tsx"))).toBe(false);
    expect(
      existsSync(
        "src/app/dashboard/vehicles/[vehicleId]/work-orders/loading.tsx",
      ),
    ).toBe(false);
  });

  it("queries hide vehicles the viewer cannot see; client gets plain DTOs", () => {
    const queries = readSource("src/server/work-orders/work-order-queries.ts");
    expect(queries).toContain("knowledgeVehicleWhere(viewer)");
    expect(queries).not.toMatch(/fetch\(|http\.get/);
    const section = readSource(
      "src/components/work-orders/work-order-section.tsx",
    );
    expect(section).not.toContain("@/generated/prisma");
    expect(
      readSource("src/components/work-orders/work-order-editor.tsx"),
    ).not.toContain("@/generated/prisma");
  });
});
