import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  emptyServiceItemForm,
  serviceItemFormFromVersion,
  serviceItemPayload,
} from "@/components/service-items/service-item-form-fields";
import {
  CUSTOM_SERVICE_ITEM_NAME_VALUE,
  CUSTOM_SERVICE_ITEM_UNIT_VALUE,
} from "@/lib/service-item-options";
import type { ServiceItemVersionDto } from "@/lib/service-item-types";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const recordDetail = readSource(
  "src/components/service-records/service-record-detail.tsx",
);
const section = readSource(
  "src/components/service-items/service-item-section.tsx",
);
const card = readSource("src/components/service-items/service-item-card.tsx");
const detail = readSource(
  "src/components/service-items/service-item-detail.tsx",
);
const form = readSource(
  "src/components/service-items/service-item-form-fields.tsx",
);
const createDialog = readSource(
  "src/components/service-items/create-service-item-dialog.tsx",
);
const correctDialog = readSource(
  "src/components/service-items/correct-service-item-dialog.tsx",
);
const vehicleDetail = readSource("src/components/vehicles/vehicle-detail.tsx");

const customVersion: ServiceItemVersionDto = {
  id: "version-1",
  versionNumber: 2,
  category: "PART",
  name: "经典车专用滤芯",
  quantity: "1.500",
  unit: "桶",
  totalCost: null,
  source: "SELF_PURCHASED",
  brand: null,
  modelNumber: null,
  partNumber: null,
  supplierName: null,
  purchaseUrl: null,
  notes: null,
  correctionReason: "修正名称",
  createdByDisplayName: "管理员",
  createdAt: "2026-08-05T06:00:00.000Z",
};

describe("service item UI contracts", () => {
  it("integrates below Vehicle 2C detail without adding a vehicle-level menu", () => {
    expect(recordDetail).toContain("<ServiceItemSection");
    expect(recordDetail.indexOf("版本历史")).toBeLessThan(
      recordDetail.indexOf("<ServiceItemSection"),
    );
    expect(vehicleDetail).not.toContain("零件与耗材");
  });

  it("shows summaries, cost boundary, active actions, archive notice, and empty state", () => {
    for (const text of [
      "零件与耗材",
      "明细数量",
      "已填写明细费用小计",
      "明细费用仅作拆分记录，不会自动修改维修保养总费用。",
      "新增零件",
      "新增耗材",
      "该车辆已归档，只能查看已有零件与耗材明细。",
      "暂无零件与耗材明细",
      "可使用上方按钮录入第一条明细。",
    ])
      expect(section).toContain(text);
    expect(section).toContain('vehicleStatus === "ACTIVE"');
  });

  it("renders compact cards without edit/delete and with safe external links", () => {
    for (const text of [
      "Version {version.versionNumber}",
      "已更正",
      "费用未填写",
      "打开购买链接",
      "查看详情",
    ]) {
      expect(card).toContain(text);
    }
    expect(card).toContain('rel="noopener noreferrer"');
    expect(card).toContain('target="_blank"');
    expect(card).toContain("break-words");
    expect(card).not.toContain("删除");
    expect(card).not.toContain("编辑");
  });

  it("renders all detail fields, version history, and super-admin correction gating", () => {
    for (const text of [
      "当前有效版本",
      "版本历史",
      "更正原因",
      "更正明细",
      "打开购买链接",
    ]) {
      expect(detail).toContain(text);
    }
    expect(detail).toContain("{canCorrect ? (");
    expect(detail).not.toContain("恢复旧版本");
    expect(detail).not.toContain("dangerouslySetInnerHTML");
  });

  it("provides the approved fields and category-aware OTHER controls", () => {
    for (const text of [
      "名称",
      "数量",
      "单位",
      "来源",
      "总费用（选填）",
      "品牌",
      "型号",
      "零件编号",
      "供应商",
      "购买链接",
      "备注",
    ]) {
      expect(form).toContain(text);
    }
    expect(form).toContain("changeCategory");
    expect(form).toContain("CUSTOM_SERVICE_ITEM_NAME_VALUE");
    expect(form).toContain("CUSTOM_SERVICE_ITEM_UNIT_VALUE");
    expect(form).toContain('quantity: "1"');
    expect(form).toContain('source: "UNKNOWN"');
  });

  it("blocks duplicate submission and closing while pending, then toasts and refreshes", () => {
    for (const dialog of [createDialog, correctDialog]) {
      expect(dialog).toContain("if (isPending)");
      expect(dialog).toContain("if (!isPending)");
      expect(dialog).toContain("isPending={isPending}");
      expect(dialog).toContain("toast.success");
      expect(dialog).toContain("router.refresh()");
      expect(dialog).toContain("<InlineAlert");
    }
  });
});

describe("service item form payload", () => {
  it("keeps only five required fields and nullable optionals", () => {
    const formState = {
      ...emptyServiceItemForm("PART"),
      nameOption: "机油滤芯" as const,
      unitOption: "个" as const,
    };
    expect(serviceItemPayload(formState)).toEqual({
      category: "PART",
      name: "机油滤芯",
      quantity: "1",
      unit: "个",
      totalCost: null,
      source: "UNKNOWN",
      brand: null,
      modelNumber: null,
      partNumber: null,
      supplierName: null,
      purchaseUrl: null,
      notes: null,
    });
  });

  it("trims custom values and keeps both sentinels out of payloads", () => {
    const payload = serviceItemPayload({
      ...emptyServiceItemForm("CONSUMABLE"),
      nameOption: CUSTOM_SERVICE_ITEM_NAME_VALUE,
      customName: "  特殊清洗液  ",
      unitOption: CUSTOM_SERVICE_ITEM_UNIT_VALUE,
      customUnit: "  桶  ",
    });
    expect(payload.name).toBe("特殊清洗液");
    expect(payload.unit).toBe("桶");
    expect(payload).not.toHaveProperty("nameOption");
    expect(payload).not.toHaveProperty("unitOption");
    expect(JSON.stringify(payload)).not.toContain('"OTHER"');
  });

  it("prefills historical custom names, units, and nullable cost", () => {
    expect(serviceItemFormFromVersion(customVersion)).toMatchObject({
      nameOption: CUSTOM_SERVICE_ITEM_NAME_VALUE,
      customName: "经典车专用滤芯",
      unitOption: CUSTOM_SERVICE_ITEM_UNIT_VALUE,
      customUnit: "桶",
      totalCost: "",
    });
  });
});
