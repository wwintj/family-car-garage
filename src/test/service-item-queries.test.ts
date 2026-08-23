import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  formatServiceItemCreatedAt,
  formatServiceItemQuantity,
  getSafePurchaseUrl,
} from "@/lib/service-item-format";
import type { ServiceItemVersionDto } from "@/lib/service-item-types";
import { summarizeServiceItems } from "@/server/service-items/service-item-queries";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const queries = readSource("src/server/service-items/service-item-queries.ts");
const recordPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/service/[recordId]/page.tsx",
);
const itemPage = readSource(
  "src/app/dashboard/vehicles/[vehicleId]/service/[recordId]/items/[itemId]/page.tsx",
);

function version(totalCost: string | null): ServiceItemVersionDto {
  return {
    id: `version-${totalCost ?? "null"}`,
    versionNumber: 1,
    category: "PART",
    name: "机油滤芯",
    quantity: "1.000",
    unit: "个",
    totalCost,
    source: "UNKNOWN",
    brand: null,
    modelNumber: null,
    partNumber: null,
    supplierName: null,
    purchaseUrl: null,
    notes: null,
    correctionReason: null,
    createdByDisplayName: "测试用户",
    createdAt: "2026-08-05T06:00:00.000Z",
  };
}

describe("service item queries and summary", () => {
  it("counts parents and sums only supplied latest non-null costs with Decimal", () => {
    const items = [
      { currentVersion: version("60.00") },
      { currentVersion: version(null) },
      { currentVersion: version("100.00") },
    ];
    expect(summarizeServiceItems(items)).toEqual({
      count: 3,
      totalCost: "160.00",
    });
    expect(summarizeServiceItems([{ currentVersion: version(null) }])).toEqual({
      count: 1,
      totalCost: null,
    });
  });

  it("selects only latest versions for cards and all versions for detail", () => {
    const sectionStart = queries.indexOf(
      "export async function getServiceItemSectionForUser",
    );
    const detailStart = queries.indexOf(
      "export async function getServiceItemForUser",
    );
    const section = queries.slice(sectionStart, detailStart);
    const detail = queries.slice(detailStart);
    expect(section).toContain('orderBy: { createdAt: "desc" }');
    expect(section).toContain('orderBy: { versionNumber: "desc" }');
    expect(section).toContain("take: 1");
    expect(detail).toContain('orderBy: { versionNumber: "desc" }');
    expect(detail).toContain("versions: item.versions.map(mapVersion)");
  });

  it("enforces Vehicle, ServiceRecord, and ServiceItem ownership in database queries", () => {
    expect(queries).toContain("canViewAllVehicles(actor.role)");
    expect(queries).toContain("accessGrants:");
    expect(queries).toContain("where: { id: serviceRecordId }");
    expect(queries).toContain("where: { id: itemId }");
    for (const page of [recordPage, itemPage]) {
      expect(page).toContain('export const dynamic = "force-dynamic"');
      expect(page).toContain("requireDashboardUser()");
      expect(page).toContain("notFound()");
    }
  });

  it("serializes Decimal and Date values for client components", () => {
    expect(queries).toContain("version.quantity.toString()");
    expect(queries).toContain("version.totalCost?.toString() ?? null");
    expect(queries).toContain("version.createdAt.toISOString()");
    expect(queries).toContain("new Prisma.Decimal(0)");
    expect(queries).not.toContain("Number(");
  });
});

describe("service item safe formatting", () => {
  it("formats createdAt in Shanghai business time", () => {
    const formatted = formatServiceItemCreatedAt("2026-07-31T16:00:00.000Z");

    expect(formatted).toContain("2026年8月1日");
    expect(formatted).toContain("00:00");
  });

  it.each([
    ["1.000", "1"],
    ["1.500", "1.5"],
    ["5.250", "5.25"],
    ["9999999.999", "9999999.999"],
  ])("formats quantity %s as %s without Number conversion", (input, output) => {
    expect(formatServiceItemQuantity(input)).toBe(output);
  });

  it("only returns absolute HTTP and HTTPS purchase URLs", () => {
    expect(getSafePurchaseUrl("https://example.com/item")).toBe(
      "https://example.com/item",
    );
    expect(getSafePurchaseUrl("http://example.com/item")).toBe(
      "http://example.com/item",
    );
    expect(getSafePurchaseUrl("javascript:alert(1)")).toBeNull();
    expect(getSafePurchaseUrl("/relative")).toBeNull();
    expect(getSafePurchaseUrl(null)).toBeNull();
  });
});
