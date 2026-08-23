import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  emptyEnergyRecordForm,
  energyRecordFormFromVersion,
  energyRecordPayload,
} from "@/components/energy-records/energy-record-form-fields";
import { OTHER_FUEL_GRADE } from "@/lib/energy-record-fuel-grades";
import type { EnergyRecordVersionDto } from "@/lib/energy-record-types";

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
const fuelGrades = readSource("src/lib/energy-record-fuel-grades.ts");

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

  it("renders Shanghai zh-CN date/time and CNY values", () => {
    expect(format).toContain("formatBusinessDateTime");
    expect(format).toContain('new Intl.NumberFormat("zh-CN"');
    expect(format).toContain('currency: "CNY"');
    expect(format).toContain("isoToBusinessDateTimeLocal");
    expect(format).toContain("businessDateTimeLocalToIso");
    expect(format).not.toContain("getTimezoneOffset()");
  });
});

describe("energy record dialogs and history UI", () => {
  it("provides powertrain-aware fuel and charging dialogs with tri-state full-tank selection", () => {
    expect(createDialog).toContain("CreateFuelRecordDialog");
    expect(createDialog).toContain("CreateChargingRecordDialog");
    expect(createDialog).toContain("powertrain");
    expect(correctionDialog).toContain("powertrain");
    expect(form).toContain("是否加满");
    expect(form).toContain('<option value="">未填写</option>');
    expect(form).toContain("充电方式");
    expect(form).toContain("起始电量");
    expect(form).toContain("结束电量");
    expect(form).toContain("充电时长");
  });

  it("uses a Select with standard/custom fuel grades and keeps OTHER out of payloads", () => {
    expect(form).toContain("getFuelGradeOptions(powertrain)");
    expect(form).toContain("<Select");
    expect(form).toContain("OTHER_FUEL_GRADE");
    expect(form).toContain("自定义油品标号");
    expect(form).toContain("resolveFuelGradeValue(");
    expect(fuelGrades).toContain('"89#汽油"');
    expect(fuelGrades).toContain('"101#汽油"');
    expect(fuelGrades).toContain('"0#柴油"');
    expect(fuelGrades).toContain('"-35#柴油"');
    expect(fuelGrades).toContain("customValue.trim() || null");
    expect(fuelGrades).not.toContain('return "OTHER"');
  });

  it("keeps only fuel total cost required on create and preserves charging requirements", () => {
    expect(form).toContain(
      'const requiresOccurredAt = type === "CHARGING" || mode === "correction"',
    );
    expect(form).toContain(
      'const requiresQuantityFields = type === "CHARGING"',
    );
    expect(form).toContain("required={requiresOccurredAt}");
    expect(form.match(/required=\{requiresQuantityFields\}/g)).toHaveLength(2);
    expect(form).toContain('type === "FUEL" && mode === "create"');
    expect(form).toContain("? null");
    expect(form).toContain('value === "" ? null : value === "true"');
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

  it("highlights fuel station, total cost, and grade while rendering nullable values", () => {
    expect(list).toContain("未填写加油站");
    expect(list).toContain("油号未填写");
    expect(list).toContain("text-primary mt-2 text-2xl font-semibold");
    expect(list).toContain("text-base font-semibold break-words");
    expect(list).toContain("bg-primary-soft text-primary");
    expect(list).toContain("version.odometerKm === null");
    expect(list).toContain("version.quantity === null");
    expect(list).toContain('"未填写"');
    expect(list).toContain('"暂无"');
    expect(list).toContain("min-w-0");
    expect(detail).toContain("version.odometerKm === null");
    expect(detail).toContain("version.quantity === null");
    expect(detail).toContain("version.isFullTank === null");
  });
});

describe("energy record form state and payloads", () => {
  const version: EnergyRecordVersionDto = {
    id: "version-1",
    versionNumber: 1,
    occurredAt: "2026-07-30T05:00:00.000Z",
    odometerKm: null,
    quantity: null,
    totalCost: "360.00",
    unitPrice: null,
    stationName: null,
    locationName: null,
    notes: null,
    fuelGrade: "E10 95#",
    isFullTank: null,
    chargingMode: null,
    startSoc: null,
    endSoc: null,
    durationMinutes: null,
    correctionReason: null,
    createdByDisplayName: "测试用户",
    createdAt: "2026-07-30T05:00:00.000Z",
  };

  it("uses the current Shanghai time for a new record", () => {
    vi.useFakeTimers();

    try {
      vi.setSystemTime(new Date("2026-07-31T16:00:00.000Z"));
      expect(emptyEnergyRecordForm().occurredAt).toBe("2026-08-01T00:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("normalizes empty fuel create fields and full-tank values to three states", () => {
    const form = {
      ...emptyEnergyRecordForm(),
      occurredAt: "",
      totalCost: "360.00",
    };

    expect(energyRecordPayload("FUEL", form, "create")).toMatchObject({
      occurredAt: null,
      odometerKm: null,
      quantity: null,
      totalCost: "360.00",
      fuelGrade: null,
      isFullTank: null,
    });
    const fullTankPayload = energyRecordPayload(
      "FUEL",
      { ...form, isFullTank: "true" },
      "create",
    );
    const partialTankPayload = energyRecordPayload(
      "FUEL",
      { ...form, isFullTank: "false" },
      "create",
    );
    expect(
      fullTankPayload.type === "FUEL" ? fullTankPayload.isFullTank : undefined,
    ).toBe(true);
    expect(
      partialTankPayload.type === "FUEL"
        ? partialTankPayload.isFullTank
        : undefined,
    ).toBe(false);
  });

  it("submits custom fuel values without exposing the UI sentinel", () => {
    const payload = energyRecordPayload(
      "FUEL",
      {
        ...emptyEnergyRecordForm(),
        totalCost: "360.00",
        fuelGradeOption: OTHER_FUEL_GRADE,
        customFuelGrade: "  特殊燃油  ",
      },
      "create",
    );

    expect(payload.type === "FUEL" ? payload.fuelGrade : undefined).toBe(
      "特殊燃油",
    );
    expect(JSON.stringify(payload)).not.toContain(OTHER_FUEL_GRADE);
    expect(payload).not.toHaveProperty("fuelGradeOption");
    expect(payload).not.toHaveProperty("customFuelGrade");
  });

  it("prefills nullable and historical custom fuel values without rewriting", () => {
    expect(energyRecordFormFromVersion(version, "GASOLINE")).toMatchObject({
      occurredAt: "2026-07-30T13:00",
      odometerKm: "",
      quantity: "",
      fuelGradeOption: OTHER_FUEL_GRADE,
      customFuelGrade: "E10 95#",
      isFullTank: "",
    });
  });

  it("keeps charging payload values required and unchanged", () => {
    const payload = energyRecordPayload(
      "CHARGING",
      {
        ...emptyEnergyRecordForm(),
        occurredAt: "2026-07-30T13:00",
        odometerKm: "12345.6",
        quantity: "52.600",
        totalCost: "60.00",
      },
      "create",
    );

    expect(payload).toMatchObject({
      odometerKm: "12345.6",
      quantity: "52.600",
      totalCost: "60.00",
    });
    if (payload.occurredAt === null) {
      throw new Error("charging occurredAt must remain required");
    }
    expect(payload.occurredAt).toBe("2026-07-30T05:00:00.000Z");
  });
});
