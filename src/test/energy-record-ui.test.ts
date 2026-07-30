import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const vehicleDetail = readSource("src/components/vehicles/vehicle-detail.tsx");
const list = readSource("src/components/energy-records/energy-record-page.tsx");
const detail = readSource(
  "src/components/energy-records/energy-record-detail.tsx",
);
const createDialog = readSource(
  "src/components/energy-records/create-energy-record-dialog.tsx",
);
const correctionDialog = readSource(
  "src/components/energy-records/correct-energy-record-dialog.tsx",
);
const form = readSource(
  "src/components/energy-records/energy-record-form-fields.tsx",
);
const format = readSource("src/lib/energy-record-format.ts");

describe("energy record navigation and list UI", () => {
  it("adds an energy entry for every vehicle viewer", () => {
    expect(vehicleDetail).toContain(
      "href={`/dashboard/vehicles/${vehicle.id}/energy`}",
    );
    expect(vehicleDetail).toContain("能源记录");
  });

  it("uses compatibility-aware create buttons, archive notice, summaries, cards, and empty state", () => {
    expect(list).toContain("isEnergyTypeCompatibleWithPowertrain");
    expect(list).toContain("新增加油记录");
    expect(list).toContain("新增充电记录");
    expect(list).toContain("该车辆已归档，只能查看历史能源记录。");
    expect(list).toContain("加油汇总");
    expect(list).toContain("充电汇总");
    expect(list).toContain("暂无能源记录");
    expect(list).toContain("grid gap-4 md:grid-cols-2 xl:grid-cols-3");
    expect(list).not.toContain("<table");
  });

  it("renders local zh-CN date/time and CNY values", () => {
    expect(format).toContain('new Intl.DateTimeFormat("zh-CN"');
    expect(format).toContain('new Intl.NumberFormat("zh-CN"');
    expect(format).toContain('currency: "CNY"');
    expect(format).toContain("getTimezoneOffset()");
    expect(format).toContain("toISOString()");
  });
});

describe("energy record dialogs and history UI", () => {
  it("provides fuel and charging dialogs with explicit full-tank selection", () => {
    expect(createDialog).toContain("CreateFuelRecordDialog");
    expect(createDialog).toContain("CreateChargingRecordDialog");
    expect(form).toContain("是否加满");
    expect(form).toContain('<option disabled value="">');
    expect(form).toContain("充电方式");
    expect(form).toContain("起始电量");
    expect(form).toContain("结束电量");
    expect(form).toContain("充电时长");
  });

  it("keeps failed forms open and blocks all close paths while pending", () => {
    for (const dialog of [createDialog, correctionDialog]) {
      expect(dialog).toContain("if (!isPending)");
      expect(dialog).toContain("isPending={isPending}");
      expect(dialog).toContain("<InlineAlert");
      expect(dialog).toContain("router.refresh()");
      expect(dialog).toContain("toast.success");
    }
  });

  it("shows full current and historical versions and gates correction", () => {
    expect(detail).toContain("当前有效版本");
    expect(detail).toContain("版本历史");
    expect(detail).toContain("Version {version.versionNumber}");
    expect(detail).toContain("原始记录");
    expect(detail).toContain("更正原因");
    expect(detail).toContain("{canCorrect ? (");
    expect(detail).toContain("更正记录");
    expect(correctionDialog).toContain("记录类型：");
    expect(correctionDialog).toContain("correctionReason");
  });
});
