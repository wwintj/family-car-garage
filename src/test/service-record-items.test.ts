import { describe, expect, it } from "vitest";

import {
  CUSTOM_SERVICE_ITEM_VALUE,
  getServiceItemOptions,
  isStandardServiceItem,
  MAINTENANCE_ITEM_OPTIONS,
  REPAIR_ITEM_OPTIONS,
  resolveServiceItemFormState,
  resolveServiceItemValue,
} from "@/lib/service-record-items";

describe("service record item options", () => {
  it("contains every approved maintenance and repair option", () => {
    expect(MAINTENANCE_ITEM_OPTIONS).toHaveLength(14);
    expect(MAINTENANCE_ITEM_OPTIONS).toContain("常规保养");
    expect(MAINTENANCE_ITEM_OPTIONS).toContain("车辆检测");
    expect(REPAIR_ITEM_OPTIONS).toHaveLength(11);
    expect(REPAIR_ITEM_OPTIONS).toContain("发动机维修");
    expect(REPAIR_ITEM_OPTIONS).toContain("内饰维修");
  });

  it("keeps the two item families separate", () => {
    expect(getServiceItemOptions("MAINTENANCE")).toBe(MAINTENANCE_ITEM_OPTIONS);
    expect(getServiceItemOptions("REPAIR")).toBe(REPAIR_ITEM_OPTIONS);
    expect(isStandardServiceItem("MAINTENANCE", "发动机维修")).toBe(false);
    expect(isStandardServiceItem("REPAIR", "更换机油")).toBe(false);
  });

  it("maps standard and historical custom values without rewriting", () => {
    expect(resolveServiceItemFormState("MAINTENANCE", "更换机油")).toEqual({
      itemOption: "更换机油",
      customItemTitle: "",
    });
    expect(
      resolveServiceItemFormState("MAINTENANCE", "经典车专项整备"),
    ).toEqual({
      itemOption: CUSTOM_SERVICE_ITEM_VALUE,
      customItemTitle: "经典车专项整备",
    });
  });

  it("never resolves the UI sentinel into a business value", () => {
    expect(resolveServiceItemValue("更换机油", "ignored")).toBe("更换机油");
    expect(
      resolveServiceItemValue(CUSTOM_SERVICE_ITEM_VALUE, "  经典车专项整备  "),
    ).toBe("经典车专项整备");
    expect(
      resolveServiceItemValue(CUSTOM_SERVICE_ITEM_VALUE, "   "),
    ).toBeNull();
    expect(
      resolveServiceItemValue(CUSTOM_SERVICE_ITEM_VALUE, "自定义"),
    ).not.toBe(CUSTOM_SERVICE_ITEM_VALUE);
  });
});
