import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import {
  emptyServiceRecordForm,
  serviceRecordFormFromVersion,
  serviceRecordPayload,
} from "@/components/service-records/service-record-form-fields";
import { CUSTOM_SERVICE_ITEM_VALUE } from "@/lib/service-record-items";
import type { ServiceRecordVersionDto } from "@/lib/service-record-types";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const vehicleDetail = readSource("src/components/vehicles/vehicle-detail.tsx");
const list = readSource(
  "src/components/service-records/service-record-page.tsx",
);
const detail = readSource(
  "src/components/service-records/service-record-detail.tsx",
);
const form = readSource(
  "src/components/service-records/service-record-form-fields.tsx",
);
const createDialog = readSource(
  "src/components/service-records/create-service-record-dialog.tsx",
);
const correctionDialog = readSource(
  "src/components/service-records/correct-service-record-dialog.tsx",
);

const customVersion: ServiceRecordVersionDto = {
  id: "version-1",
  versionNumber: 1,
  type: "MAINTENANCE",
  occurredAt: "2026-07-30T05:00:00.000Z",
  odometerKm: null,
  title: "经典车专项整备",
  totalCost: "680.00",
  providerName: null,
  locationName: null,
  description: null,
  notes: null,
  correctionReason: null,
  createdByDisplayName: "测试用户",
  createdAt: "2026-07-30T05:00:00.000Z",
};

describe("service record UI", () => {
  it("adds the vehicle entry without removing the energy entry", () => {
    expect(vehicleDetail).toContain(
      "href={`/dashboard/vehicles/${vehicle.id}/service`}",
    );
    expect(vehicleDetail).toContain("维修与保养");
    expect(vehicleDetail).toContain(
      "href={`/dashboard/vehicles/${vehicle.id}/energy`}",
    );
  });

  it("shows create buttons, archive notice, summaries, cards, and empty state", () => {
    for (const text of [
      "新增保养记录",
      "新增维修记录",
      "该车辆已归档，只能查看历史维修与保养记录。",
      "保养汇总",
      "维修汇总",
      "整体汇总",
      "暂无维修与保养记录",
      "未填写服务商",
    ]) {
      expect(list).toContain(text);
    }
    expect(list).toContain("text-primary mt-2 text-2xl font-semibold");
    expect(list).toContain("text-lg font-semibold break-words");
    expect(list).toContain("formatServiceOdometer");
  });

  it("provides accessible standard/custom fields and correction type switching", () => {
    expect(form).toContain("<Select");
    expect(form).toContain("项目名称");
    expect(form).toContain("自定义项目名称");
    expect(form).toContain("服务商或维修厂");
    expect(form).toContain("维修/保养详情");
    expect(form).toContain('mode === "correction"');
    expect(form).toContain("changeType");
    expect(form).toContain('required={mode === "correction"}');
    expect(form).toContain("sm:col-span-2");
  });

  it("keeps dialogs open and blocks duplicate submission while pending", () => {
    for (const dialog of [createDialog, correctionDialog]) {
      expect(dialog).toContain("if (isPending)");
      expect(dialog).toContain("if (!isPending)");
      expect(dialog).toContain("isPending={isPending}");
      expect(dialog).toContain("<InlineAlert");
      expect(dialog).toContain("toast.success");
      expect(dialog).toContain("router.refresh()");
    }
  });

  it("shows full current and historical versions with super-admin correction gating", () => {
    expect(detail).toContain("当前有效版本");
    expect(detail).toContain("版本历史");
    expect(detail).toContain("Version {version.versionNumber}");
    expect(detail).toContain("原始记录");
    expect(detail).toContain("更正原因");
    expect(detail).toContain("{canCorrect ? (");
    expect(detail).not.toContain("删除");
    expect(detail).not.toContain("恢复");
  });
});

describe("service record form state and payload", () => {
  it("uses the current Shanghai time for a new record", () => {
    vi.useFakeTimers();

    try {
      vi.setSystemTime(new Date("2026-07-31T16:00:00.000Z"));
      expect(emptyServiceRecordForm("MAINTENANCE").occurredAt).toBe(
        "2026-08-01T00:00",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows a cleared create time and optional fields", () => {
    const payload = serviceRecordPayload(
      {
        ...emptyServiceRecordForm("MAINTENANCE"),
        occurredAt: "",
        itemOption: "更换机油",
        totalCost: "0.00",
      },
      "create",
    );

    expect(payload).toMatchObject({
      type: "MAINTENANCE",
      occurredAt: null,
      odometerKm: null,
      title: "更换机油",
      totalCost: "0.00",
      providerName: null,
      locationName: null,
      description: null,
      notes: null,
    });
  });

  it("keeps OTHER out of payloads and trims custom titles", () => {
    const payload = serviceRecordPayload(
      {
        ...emptyServiceRecordForm("REPAIR"),
        itemOption: CUSTOM_SERVICE_ITEM_VALUE,
        customItemTitle: "  特殊维修项目  ",
        totalCost: "100.00",
      },
      "create",
    );

    expect(payload.title).toBe("特殊维修项目");
    expect(JSON.stringify(payload)).not.toContain(CUSTOM_SERVICE_ITEM_VALUE);
    expect(payload).not.toHaveProperty("itemOption");
    expect(payload).not.toHaveProperty("customItemTitle");
  });

  it("prefills historical custom titles without rewriting", () => {
    expect(serviceRecordFormFromVersion(customVersion)).toMatchObject({
      type: "MAINTENANCE",
      occurredAt: "2026-07-30T13:00",
      odometerKm: "",
      itemOption: CUSTOM_SERVICE_ITEM_VALUE,
      customItemTitle: "经典车专项整备",
      providerName: "",
    });
  });

  it("submits datetime-local values as Shanghai business time", () => {
    const payload = serviceRecordPayload(
      {
        ...emptyServiceRecordForm("MAINTENANCE"),
        occurredAt: "2026-07-30T13:00",
        itemOption: "更换机油",
        totalCost: "680.00",
      },
      "create",
    );

    expect(payload.occurredAt).toBe("2026-07-30T05:00:00.000Z");
  });
});
