import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  emptyModificationFields,
  readCandidates,
} from "@/lib/modification-types";
import {
  EXPIRING_DAYS,
  packageUseBlocker,
  remainingUses,
  termStatus,
  type TermInput,
} from "@/lib/warranty-types";
import { emptyWorkOrderPayload } from "@/lib/work-order-types";
import {
  addLinkSchema,
  applyConfigSchema,
  createModificationSchema,
} from "@/server/modifications/modification-validation";
import { WarrantyError } from "@/server/warranty/warranty-errors";
import { warrantyErrorResponse } from "@/server/warranty/warranty-http";
import {
  addCoveragesSchema,
  createClaimSchema,
  createPackageSchema,
  createPolicySchema,
  updatePolicySchema,
} from "@/server/warranty/warranty-validation";
import { workOrderErrorResponse } from "@/server/work-orders/work-order-http";
import {
  toSubmission,
  workOrderPayloadSchema,
} from "@/server/work-orders/work-order-validation";

/**
 * Pure rules, validation and structure of M9 (warranty, packages, free and
 * paid work, modifications). Package locking, rollback and the database
 * triggers run against real MySQL in the isolated-database end-to-end
 * check. Synthetic data only.
 */

const M8_MIGRATION_SHA256 =
  "4e06028a657682a93e2d0af7219661f7d1eb8bd6d52f04a7d3d2a15cf6abeae7";

function readSource(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const term = (overrides: Partial<TermInput> = {}): TermInput => ({
  startsOn: "2024-01-01",
  endsOn: "2027-01-31",
  endKm: null,
  isVoided: false,
  ...overrides,
});

describe("M9 warranty and package status", () => {
  const today = "2026-12-12";

  it("is expiring within 60 days and active from 61", () => {
    expect(termStatus(term({ endsOn: "2027-02-10" }), today, null)).toEqual({
      state: "EXPIRING",
      daysLeft: EXPIRING_DAYS,
      kmLeft: null,
      expiredBy: null,
    });
    expect(termStatus(term({ endsOn: "2027-02-11" }), today, null).state).toBe(
      "ACTIVE",
    );
    expect(termStatus(term({ endsOn: today }), today, null)).toMatchObject({
      state: "EXPIRING",
      daysLeft: 0,
    });
  });

  it("counts kilometres exactly and is expiring within 2000 km", () => {
    const status = termStatus(
      term({ endsOn: "2032-01-01", endKm: "32000.0" }),
      today,
      "30000.0",
    );
    expect(status).toMatchObject({ state: "EXPIRING", kmLeft: "2000.0" });
    expect(
      termStatus(
        term({ endsOn: "2032-01-01", endKm: "32000.0" }),
        today,
        "29999.9",
      ).state,
    ).toBe("ACTIVE");
    expect(
      termStatus(
        term({ endsOn: "2032-01-01", endKm: "32000.0" }),
        today,
        "32000.1",
      ),
    ).toMatchObject({ state: "EXPIRED", expiredBy: "MILEAGE", kmLeft: "-0.1" });
  });

  it("an unknown odometer is not 0: only the date is judged", () => {
    expect(
      termStatus(term({ endsOn: "2032-01-01", endKm: "1000.0" }), today, null),
    ).toMatchObject({ state: "ACTIVE", kmLeft: null });
    expect(
      termStatus(term({ endsOn: null, endKm: "1000.0" }), today, null).state,
    ).toBe("ACTIVE");
  });

  it("no end date and no mileage limit cannot be judged", () => {
    expect(
      termStatus(term({ endsOn: null, endKm: null }), today, "100.0").state,
    ).toBe("UNKNOWN");
  });

  it("not started, expired by date, voided; month ends count exactly", () => {
    expect(
      termStatus(term({ startsOn: "2027-01-01" }), today, null).state,
    ).toBe("NOT_STARTED");
    expect(
      termStatus(term({ endsOn: "2026-12-11" }), today, null),
    ).toMatchObject({ state: "EXPIRED", expiredBy: "DATE", daysLeft: -1 });
    expect(
      termStatus(term({ endsOn: "2026-11-01", isVoided: true }), today, null)
        .state,
    ).toBe("VOIDED");
    expect(
      termStatus(term({ endsOn: "2027-02-28" }), "2027-01-31", null).daysLeft,
    ).toBe(28);
    expect(
      termStatus(term({ endsOn: "2028-02-29" }), "2028-02-28", null).daysLeft,
    ).toBe(1);
  });

  it("a package applies by the service's own date and odometer", () => {
    const pack = term({
      startsOn: "2026-01-01",
      endsOn: "2027-12-31",
      endKm: "60000.0",
    });
    expect(packageUseBlocker(pack, "2026-12-12", "30100.0")).toBeNull();
    expect(packageUseBlocker(pack, "2027-12-31", "60000.0")).toBeNull();
    expect(packageUseBlocker(pack, "2025-12-31", null)).toBe("NOT_STARTED");
    expect(packageUseBlocker(pack, "2028-01-01", null)).toBe("EXPIRED");
    expect(packageUseBlocker(pack, "2026-12-12", "60000.1")).toBe(
      "MILEAGE_EXCEEDED",
    );
    expect(packageUseBlocker(pack, "2026-12-12", null)).toBeNull();
    expect(
      packageUseBlocker({ ...pack, isVoided: true }, "2026-12-12", null),
    ).toBe("VOIDED");
    expect(remainingUses(2, 1)).toBe(1);
    expect(remainingUses(2, 5)).toBe(0);
  });

  it("keeps kilometres on exact decimals, not floats", () => {
    const source = readSource("src/lib/warranty-types.ts");
    expect(source).not.toMatch(/parseFloat|Number\(|\d+n\b/);
  });
});

describe("M9 validation", () => {
  const policy = (overrides: Record<string, unknown> = {}) => ({
    kind: "MANUFACTURER",
    title: "测试整车质保",
    provider: null,
    contractNumber: null,
    startsOn: "2024-01-01",
    endsOn: "2027-01-31",
    startOdometerKm: null,
    endOdometerKm: "100000",
    coverage: null,
    exclusions: null,
    confirmation: "UNCONFIRMED",
    confirmationNote: null,
    attachmentId: null,
    notes: null,
    ...overrides,
  });

  it("a warranty needs ordered dates and mileage, and a basis when confirmed", () => {
    expect(createPolicySchema.safeParse({ fields: policy() }).success).toBe(
      true,
    );
    expect(
      createPolicySchema.safeParse({ fields: policy({ endsOn: "2023-12-31" }) })
        .success,
    ).toBe(false);
    expect(
      createPolicySchema.safeParse({
        fields: policy({ startOdometerKm: "5000", endOdometerKm: "4000" }),
      }).success,
    ).toBe(false);
    expect(
      createPolicySchema.safeParse({
        fields: policy({ confirmation: "CONFIRMED" }),
      }).success,
    ).toBe(false);
    expect(
      createPolicySchema.safeParse({ fields: policy({ endOdometerKm: "-1" }) })
        .success,
    ).toBe(false);
    expect(
      createPolicySchema.safeParse({ fields: { ...policy(), extra: 1 } })
        .success,
    ).toBe(false);
    expect(
      updatePolicySchema.safeParse({ fields: policy(), reason: "  " }).success,
    ).toBe(false);
  });

  it("a package needs distinct entitlements with whole counts", () => {
    const fields = {
      name: "测试套餐",
      provider: null,
      purchasedOn: null,
      pricePaid: "1999",
      validFrom: "2026-01-01",
      validUntil: "2027-12-31",
      mileageLimitKm: "60000",
      confirmation: "UNCONFIRMED",
      attachmentId: null,
      notes: null,
    };
    const parsed = createPackageSchema.safeParse({
      fields,
      items: [{ name: "机油保养", quantity: 2 }],
    });
    expect(parsed.success && parsed.data.fields.pricePaid).toBe("1999.00");
    for (const items of [
      [],
      [{ name: "机油保养", quantity: 0 }],
      [{ name: "机油保养", quantity: 1.5 }],
      [
        { name: "机油保养", quantity: 1 },
        { name: "机油保养", quantity: 1 },
      ],
    ]) {
      expect(createPackageSchema.safeParse({ fields, items }).success).toBe(
        false,
      );
    }
    expect(
      createPackageSchema.safeParse({
        fields: { ...fields, validUntil: "2025-01-01" },
        items: [{ name: "机油保养", quantity: 2 }],
      }).success,
    ).toBe(false);
  });

  it("a coverage needs the target of its kind; only packages count uses", () => {
    const coverage = (overrides: Record<string, unknown>) =>
      addCoveragesSchema.safeParse({
        coverages: [
          {
            serviceItemId: null,
            kind: "PACKAGE",
            packageItemId: "pkgitem1",
            policyId: null,
            claimId: null,
            quantity: 1,
            estimatedValue: null,
            notes: null,
            ...overrides,
          },
        ],
      }).success;
    expect(coverage({})).toBe(true);
    expect(coverage({ packageItemId: null })).toBe(false);
    expect(coverage({ quantity: 0 })).toBe(false);
    expect(
      coverage({ kind: "WARRANTY", packageItemId: null, policyId: "policy1" }),
    ).toBe(true);
    expect(coverage({ kind: "WARRANTY", packageItemId: null })).toBe(false);
    expect(
      coverage({ kind: "GOODWILL", packageItemId: null, policyId: "policy1" }),
    ).toBe(false);
    expect(
      coverage({ kind: "GOODWILL", packageItemId: null, quantity: 2 }),
    ).toBe(false);
    expect(
      coverage({ kind: "CAMPAIGN", packageItemId: null, estimatedValue: "-1" }),
    ).toBe(false);
  });

  it("claim amounts are non-negative money", () => {
    const claim = {
      policyId: null,
      serviceRecordId: null,
      reportedOn: "2026-12-05",
      issue: "测试问题",
      status: "APPROVED",
      approvedAmount: "1200",
      ownerPaid: "0",
      notes: null,
    };
    const parsed = createClaimSchema.safeParse(claim);
    expect(parsed.success && parsed.data.approvedAmount).toBe("1200.00");
    expect(
      createClaimSchema.safeParse({ ...claim, ownerPaid: "-5" }).success,
    ).toBe(false);
    expect(
      createClaimSchema.safeParse({ ...claim, status: "PAID" }).success,
    ).toBe(false);
  });

  it("modification candidates take only http(s) links and known fields", () => {
    const fields = {
      ...emptyModificationFields(),
      title: "测试改装",
      candidates: [
        {
          name: "候选 A",
          partId: null,
          url: "https://shop.example/a",
          estimate: "100",
          notes: null,
          chosen: true,
        },
      ],
    };
    expect(createModificationSchema.safeParse({ fields }).success).toBe(true);
    expect(
      createModificationSchema.safeParse({
        fields: {
          ...fields,
          candidates: [{ ...fields.candidates[0], url: "javascript:alert(1)" }],
        },
      }).success,
    ).toBe(false);
    expect(emptyModificationFields()).toMatchObject({
      compliance: "UNKNOWN",
      warrantyImpact: "UNKNOWN",
    });
    expect(
      addLinkSchema.safeParse({
        kind: "SPEC_CHANGE",
        targetId: "x1",
        note: null,
      }).success,
    ).toBe(false);
  });

  it("configuration changes are checked against the spec catalog", () => {
    const change = (overrides: Record<string, unknown>) => ({
      key: "wheelSizeFront",
      value: "19x8.5J ET35",
      unit: null,
      originalValue: null,
      originalUnit: null,
      ...overrides,
    });
    const apply = (changes: unknown[]) =>
      applyConfigSchema.safeParse({
        changes,
        confirmation: "CONFIRMED",
        reason: "测试",
      }).success;
    expect(apply([change({})])).toBe(true);
    expect(
      apply([change({ key: "engineOilCapacity", unit: "kg", value: "5" })]),
    ).toBe(false);
    expect(apply([change({ originalValue: "18x8J", originalUnit: "L" })])).toBe(
      false,
    );
    expect(apply([change({ key: "noSuchKey" })])).toBe(false);
    expect(apply([change({}), change({})])).toBe(false);
    expect(apply([])).toBe(false);
  });

  it("reads stored candidates in one key order and drops malformed ones", () => {
    const stored = [
      {
        chosen: true,
        url: null,
        name: "A",
        notes: null,
        partId: "p1",
        estimate: "1.00",
      },
      { foo: 1 },
      "x",
    ];
    expect(JSON.stringify(readCandidates(stored))).toBe(
      JSON.stringify([
        {
          name: "A",
          partId: "p1",
          url: null,
          estimate: "1.00",
          notes: null,
          chosen: true,
        },
      ]),
    );
    expect(readCandidates(null)).toEqual([]);
  });
});

describe("M9 work order coverage", () => {
  const base = {
    ...emptyWorkOrderPayload(),
    occurredAt: "2026-12-12T02:30:00.000Z",
    title: "测试保养",
    totalCost: "620",
    items: [
      {
        category: "CONSUMABLE" as const,
        name: "机油",
        quantity: "4",
        unit: "升",
        totalCost: "0",
        source: "SERVICE_PROVIDER" as const,
        brand: null,
        modelNumber: null,
        partNumber: null,
        supplierName: null,
        purchaseUrl: null,
        notes: null,
      },
    ],
  };
  const coverage = (overrides: Record<string, unknown> = {}) => ({
    itemIndex: 0,
    kind: "PACKAGE" as const,
    packageItemId: "pkgitem1",
    policyId: null,
    claimId: null,
    quantity: "1",
    estimatedValue: null,
    notes: null,
    ...overrides,
  });

  it("drafts saved before M9 have no coverage and still parse", () => {
    const { coverage: _dropped, ...legacy } = base;
    expect(_dropped).toEqual([]);
    const parsed = workOrderPayloadSchema.safeParse(legacy);
    expect(parsed.success && parsed.data.coverage).toEqual([]);
  });

  it("submit checks each coverage and where it points", () => {
    const ok = toSubmission({ ...base, coverage: [coverage()] });
    expect(ok.ok && ok.value.coverage).toEqual([
      {
        itemIndex: 0,
        input: expect.objectContaining({
          kind: "PACKAGE",
          packageItemId: "pkgitem1",
          quantity: 1,
          serviceItemId: null,
        }),
      },
    ]);
    const bad = toSubmission({
      ...base,
      coverage: [
        coverage({ itemIndex: 3 }),
        coverage({ quantity: "x" }),
        coverage({ kind: "GOODWILL", packageItemId: null, quantity: "2" }),
      ],
    });
    expect(bad.ok).toBe(false);
    const issues = bad.ok ? [] : bad.issues.join("\n");
    expect(issues).toContain("费用承担第 1 项：对应的明细不存在");
    expect(issues).toContain("费用承担第 2 项");
    expect(issues).toContain("费用承担第 3 项");
  });

  it("maps package errors inside a work order to their own messages", async () => {
    const response = workOrderErrorResponse(
      new WarrantyError("PACKAGE_EXHAUSTED", "机油保养 剩余 0 次"),
    );
    expect(response?.status).toBe(409);
    expect(await response?.json()).toMatchObject({
      code: "PACKAGE_EXHAUSTED",
    });
    expect(warrantyErrorResponse(new WarrantyError("FORBIDDEN"))?.status).toBe(
      403,
    );
    expect(warrantyErrorResponse(new Error("x"))).toBeNull();
  });
});

describe("M9 schema and migration", () => {
  const migration = readSource(
    "prisma/migrations/20261217090000_mods_warranty/migration.sql",
  );

  it("leaves the M8 migration untouched and appends one", () => {
    const content = readSource(
      "prisma/migrations/20261216090000_work_orders/migration.sql",
    );
    expect(createHash("sha256").update(content).digest("hex")).toBe(
      M8_MIGRATION_SHA256,
    );
    const names = readdirSync("prisma/migrations").filter((name) =>
      /^\d/.test(name),
    );
    // M10 appended energy_finance after mods_warranty, M11 copilot, M12
    // notify_channels.
    expect(names).toHaveLength(18);
    expect(names.at(-4)).toBe("20261217090000_mods_warranty");
  });

  it("appends five audit actions after the existing 52", () => {
    const actions = /MODIFY `action` ENUM\(([^)]*)\)/
      .exec(migration)?.[1]
      ?.split(",")
      .map((value) => value.trim().replaceAll("'", ""));
    expect(actions).toHaveLength(57);
    expect(actions?.slice(52)).toEqual([
      "WARRANTY_POLICY_CHANGED",
      "SERVICE_PACKAGE_CHANGED",
      "WARRANTY_CLAIM_CHANGED",
      "SERVICE_COVERAGE_CHANGED",
      "MODIFICATION_CHANGED",
    ]);
  });

  it("creates eleven InnoDB tables with their CHECK constraints", () => {
    expect(migration.match(/CREATE TABLE/g)).toHaveLength(11);
    expect(migration.match(/ENGINE=InnoDB/g)).toHaveLength(11);
    expect(migration.match(/CHECK \(/g)).toHaveLength(18);
    for (const name of [
      "WarrantyPolicyVersion_edit_reason",
      "WarrantyPolicyVersion_dates_ordered",
      "WarrantyPolicyVersion_odometer_valid",
      "ServicePackageVersion_amounts_nonnegative",
      "ServicePackageItem_quantity_range",
      "ServiceCoverage_quantity_range",
      "ServiceCoverage_void_fields",
      "ModificationProjectVersion_edit_reason",
      "ModificationLink_void_fields",
    ]) {
      expect(migration).toContain(`CONSTRAINT \`${name}\` CHECK`);
    }
    expect(migration).not.toMatch(/DROP (TABLE|COLUMN|INDEX)/);
  });

  it("never uses foreign-key columns in CHECK constraints (MySQL 3823)", () => {
    const checks = [...migration.matchAll(/CHECK \((.*)\)/g)].map(
      (match) => match[1],
    );
    for (const column of [
      "packageItemId",
      "policyId",
      "claimId",
      "serviceItemId",
      "serviceRecordId",
      "attachmentId",
      "installationId",
      "ruleId",
      "specVersionId",
      "voidedByUserId",
    ]) {
      for (const check of checks) {
        expect(check, column).not.toContain(`\`${column}\``);
      }
    }
  });

  it("protects history with twenty-four triggers", () => {
    const triggers = [...migration.matchAll(/CREATE TRIGGER `(\w+)`/g)].map(
      (match) => match[1],
    );
    expect(triggers).toHaveLength(24);
    for (const table of [
      "WarrantyPolicy",
      "WarrantyPolicyVersion",
      "ServicePackage",
      "ServicePackageVersion",
      "ServicePackageItem",
      "WarrantyClaim",
      "WarrantyClaimVersion",
      "ModificationProject",
      "ModificationProjectVersion",
    ]) {
      expect(triggers).toContain(`${table}_prevent_update`);
      expect(triggers).toContain(`${table}_prevent_delete`);
    }
    for (const table of ["ServiceCoverage", "ModificationLink"]) {
      expect(triggers).toContain(`${table}_guard_insert`);
      expect(triggers).toContain(`${table}_guard_update`);
      expect(triggers).toContain(`${table}_prevent_delete`);
    }
  });

  it("adds reverse relations without reformatting existing models", () => {
    const schema = readSource("prisma/schema.prisma");
    expect(schema).toContain(
      "  orderDrafts    WorkOrderDraft[]\n  warranties     WarrantyPolicy[]\n",
    );
    expect(schema).toContain(
      "  partInstalls   PartInstallation[]\n  ruleDrafts     RuleDraft[]\n",
    );
    expect(schema).toContain("model ModificationLink {");
    expect(schema).toContain(
      "  confirmation     VehicleSpecConfirmation\n  confirmationNote String?",
    );
  });
});

describe("M9 structure and isolation", () => {
  const routes: [string, boolean, string][] = [
    [
      "src/app/api/vehicles/[vehicleId]/warranties/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/warranties/[policyId]/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/warranties/[policyId]/void/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/service-packages/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/service-packages/[packageId]/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/service-packages/[packageId]/void/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/warranty-claims/route.ts",
      false,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/warranty-claims/[claimId]/route.ts",
      false,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/service-records/[recordId]/coverages/route.ts",
      false,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/admin/service-coverages/[coverageId]/void/route.ts",
      true,
      "withWarrantyRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/modifications/route.ts",
      false,
      "withModificationRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/modifications/[projectId]/route.ts",
      false,
      "withModificationRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/modifications/[projectId]/links/route.ts",
      false,
      "withModificationRoute",
    ],
    [
      "src/app/api/vehicles/[vehicleId]/modifications/[projectId]/config/route.ts",
      true,
      "withModificationRoute",
    ],
    [
      "src/app/api/admin/modification-links/[linkId]/void/route.ts",
      true,
      "withModificationRoute",
    ],
  ];

  it("every route goes through the shared wrapper", () => {
    for (const [file, admin, wrapper] of routes) {
      const source = readSource(file);
      expect(source, file).toContain(wrapper);
      expect(source, file).toContain(`adminOnly: ${admin}`);
      expect(source, file).not.toMatch(/getPrismaClient|\$queryRaw/);
    }
  });

  it("super-admin rules hold in the services too", () => {
    const warranty = readSource("src/server/warranty/warranty-management.ts");
    const body = (source: string, name: string) =>
      source
        .slice(source.indexOf(`export async function ${name}`))
        .slice(0, 900);
    for (const name of [
      "createWarrantyPolicy",
      "changeWarrantyPolicy",
      "createServicePackage",
      "changeServicePackage",
      "voidServiceCoverage",
    ]) {
      expect(body(warranty, name), name).toMatch(/adminOnly: true/);
    }
    for (const name of ["createWarrantyClaim", "addServiceCoverages"]) {
      expect(body(warranty, name), name).toMatch(/adminOnly: false/);
    }
    const mods = readSource(
      "src/server/modifications/modification-management.ts",
    );
    for (const name of ["applyModificationConfig", "voidModificationLink"]) {
      expect(body(mods, name), name).toMatch(/adminOnly: true/);
    }
  });

  it("package uses lock packages in id order at READ COMMITTED", () => {
    const warranty = readSource("src/server/warranty/warranty-management.ts");
    expect(warranty).toContain(
      "$transaction(run, INVENTORY_TRANSACTION_OPTIONS)",
    );
    expect(warranty).toMatch(/ORDER BY id FOR UPDATE/);
    expect(warranty).toContain("[...new Set(ids)].sort()");
    const locked = warranty.slice(
      warranty.indexOf("export async function addCoveragesLocked"),
    );
    const order = [
      'lockRows(\n      tx,\n      "ServicePackage"',
      "packageUseBlocker(",
      "serviceCoverage.groupBy(",
      "serviceCoverage.create(",
    ].map((needle) => locked.indexOf(needle));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("work orders record coverage last, inside the same transaction", () => {
    const management = readSource(
      "src/server/work-orders/work-order-management.ts",
    );
    const submit = management.slice(
      management.indexOf("export async function submitWorkOrderDraft"),
    );
    const order = [
      "lockPartRow(",
      "writeServiceItemLocked(",
      "issueLocked(",
      "addCoveragesLocked(",
      "WORK_ORDER_SUBMITTED",
    ].map((needle) => submit.indexOf(needle));
    expect(order.every((index) => index > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("configuration changes reuse the M2 spec writer; originals are not overwritten", () => {
    const specs = readSource(
      "src/server/vehicle-specs/vehicle-spec-management.ts",
    );
    expect(specs).toContain("export async function writeVehicleSpecLocked(");
    expect(specs).toContain("export async function setVehicleSpecification(");
    expect(
      specs.slice(
        specs.indexOf("export async function setVehicleSpecification"),
      ),
    ).toContain("writeVehicleSpecLocked(transaction");
    const mods = readSource(
      "src/server/modifications/modification-management.ts",
    );
    expect(mods).toContain('scope: "CURRENT"');
    expect(mods.match(/scope: "ORIGINAL"/g)).toHaveLength(2);
    expect(mods).toContain("const missing =");
    expect(mods).not.toMatch(/vehicleSpecificationVersion\.(create|update)/);
  });

  it("pages are dynamic, 404 and have no loading.tsx", () => {
    for (const dir of [
      "src/app/dashboard/vehicles/[vehicleId]/warranty",
      "src/app/dashboard/vehicles/[vehicleId]/modifications",
      "src/app/dashboard/vehicles/[vehicleId]/modifications/[projectId]",
    ]) {
      const page = readSource(`${dir}/page.tsx`);
      expect(page, dir).toContain('export const dynamic = "force-dynamic"');
      expect(page, dir).toContain("requireDashboardUser()");
      expect(page, dir).toContain("notFound()");
      expect(existsSync(path.join(dir, "loading.tsx")), dir).toBe(false);
    }
  });

  it("queries hide vehicles the viewer cannot see; clients get plain DTOs", () => {
    for (const file of [
      "src/server/warranty/warranty-queries.ts",
      "src/server/modifications/modification-queries.ts",
    ]) {
      const source = readSource(file);
      expect(source, file).toContain("knowledgeVehicleWhere(viewer)");
      expect(source, file).not.toMatch(/fetch\(|http\.get/);
    }
    for (const file of [
      "src/components/warranty/warranty-page.tsx",
      "src/components/warranty/service-coverage-section.tsx",
      "src/components/modifications/modification-detail-page.tsx",
      "src/components/modifications/modification-list-page.tsx",
    ]) {
      expect(readSource(file), file).not.toContain("@/generated/prisma");
    }
  });

  it("expiry hints are server-rendered and import no client constants", () => {
    const alerts = readSource("src/components/warranty/term-alerts.tsx");
    expect(alerts).not.toContain('"use client"');
    expect(alerts).not.toMatch(/from "\.\/warranty-shared"/);
    expect(readSource("src/app/dashboard/page.tsx")).toContain(
      "getTermAlertsForUser",
    );
    expect(readSource("src/app/dashboard/calendar/page.tsx")).toContain(
      "getTermAlertsForUser",
    );
    // No stored reminders or notifications for warranty expiry in M9.
    expect(readSource("src/server/warranty/warranty-queries.ts")).not.toMatch(
      /notification|maintenanceReminder/i,
    );
  });

  it("audit metadata carries ids and kinds, not contract or note text", () => {
    for (const file of [
      "src/server/warranty/warranty-management.ts",
      "src/server/modifications/modification-management.ts",
    ]) {
      const source = readSource(file);
      const blocks = [
        ...source.matchAll(/audit\(\s*tx,\s*actor,[^{]*\{([^}]*)\}/g),
      ].map((match) => match[1] ?? "");
      expect(blocks.length, file).toBeGreaterThanOrEqual(5);
      for (const block of blocks) {
        for (const field of [
          "coverage:",
          "exclusions:",
          "issue:",
          "goal:",
          "notes:",
        ]) {
          expect(block, `${file} ${field}`).not.toContain(field);
        }
      }
    }
  });
});
