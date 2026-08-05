import { describe, expect, it } from "vitest";

import {
  CONSUMABLE_NAME_OPTIONS,
  CUSTOM_SERVICE_ITEM_NAME_VALUE,
  CUSTOM_SERVICE_ITEM_UNIT_VALUE,
  getServiceItemNameOptions,
  isStandardServiceItemName,
  PART_NAME_OPTIONS,
  resolveServiceItemNameFormState,
  resolveServiceItemNameValue,
  resolveServiceItemUnitFormState,
  resolveServiceItemUnitValue,
  SERVICE_ITEM_UNIT_OPTIONS,
} from "@/lib/service-item-options";

describe("service item name options", () => {
  it("contains every approved part name", () => {
    expect(PART_NAME_OPTIONS).toEqual([
      "机油滤芯",
      "空气滤芯",
      "空调滤芯",
      "燃油滤芯",
      "火花塞",
      "刹车片",
      "刹车盘",
      "轮胎",
      "蓄电池",
      "雨刷",
      "灯泡",
      "保险丝",
      "皮带",
      "减震器",
    ]);
  });

  it("contains every approved consumable name without mixing categories", () => {
    expect(CONSUMABLE_NAME_OPTIONS).toEqual([
      "发动机油",
      "变速箱油",
      "刹车油",
      "防冻液",
      "玻璃水",
      "空调冷媒",
      "润滑脂",
      "清洁剂",
      "补胎液",
    ]);
    expect(isStandardServiceItemName("PART", "发动机油")).toBe(false);
    expect(isStandardServiceItemName("CONSUMABLE", "机油滤芯")).toBe(false);
  });

  it("maps standard and historical custom names", () => {
    expect(getServiceItemNameOptions("PART")).toBe(PART_NAME_OPTIONS);
    expect(resolveServiceItemNameFormState("PART", "机油滤芯")).toEqual({
      nameOption: "机油滤芯",
      customName: "",
    });
    expect(resolveServiceItemNameFormState("PART", "经典车专用滤芯")).toEqual({
      nameOption: CUSTOM_SERVICE_ITEM_NAME_VALUE,
      customName: "经典车专用滤芯",
    });
  });

  it("trims custom names and never emits the sentinel", () => {
    expect(
      resolveServiceItemNameValue(
        CUSTOM_SERVICE_ITEM_NAME_VALUE,
        "  经典车专用滤芯  ",
      ),
    ).toBe("经典车专用滤芯");
    expect(
      resolveServiceItemNameValue(CUSTOM_SERVICE_ITEM_NAME_VALUE, "   "),
    ).toBeNull();
    expect(
      resolveServiceItemNameValue(CUSTOM_SERVICE_ITEM_NAME_VALUE, "自定义"),
    ).not.toBe(CUSTOM_SERVICE_ITEM_NAME_VALUE);
  });
});

describe("service item unit options", () => {
  it("contains every approved unit", () => {
    expect(SERVICE_ITEM_UNIT_OPTIONS).toEqual([
      "个",
      "件",
      "套",
      "只",
      "条",
      "对",
      "瓶",
      "盒",
      "升",
      "毫升",
      "公斤",
      "克",
    ]);
  });

  it("maps standard and historical custom units", () => {
    expect(resolveServiceItemUnitFormState("瓶")).toEqual({
      unitOption: "瓶",
      customUnit: "",
    });
    expect(resolveServiceItemUnitFormState("桶")).toEqual({
      unitOption: CUSTOM_SERVICE_ITEM_UNIT_VALUE,
      customUnit: "桶",
    });
  });

  it("trims custom units and never emits the sentinel", () => {
    expect(
      resolveServiceItemUnitValue(CUSTOM_SERVICE_ITEM_UNIT_VALUE, "  桶  "),
    ).toBe("桶");
    expect(
      resolveServiceItemUnitValue(CUSTOM_SERVICE_ITEM_UNIT_VALUE, " "),
    ).toBeNull();
    expect(
      resolveServiceItemUnitValue(CUSTOM_SERVICE_ITEM_UNIT_VALUE, "桶"),
    ).not.toBe(CUSTOM_SERVICE_ITEM_UNIT_VALUE);
  });
});
