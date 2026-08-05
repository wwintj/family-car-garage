import type { ServiceItemCategory } from "@/lib/service-item-types";

export const PART_NAME_OPTIONS = [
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
] as const;

export const CONSUMABLE_NAME_OPTIONS = [
  "发动机油",
  "变速箱油",
  "刹车油",
  "防冻液",
  "玻璃水",
  "空调冷媒",
  "润滑脂",
  "清洁剂",
  "补胎液",
] as const;

export const SERVICE_ITEM_UNIT_OPTIONS = [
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
] as const;

export const CUSTOM_SERVICE_ITEM_NAME_VALUE = "OTHER" as const;
export const CUSTOM_SERVICE_ITEM_UNIT_VALUE = "OTHER" as const;

export type ServiceItemNameOption =
  | ""
  | (typeof PART_NAME_OPTIONS)[number]
  | (typeof CONSUMABLE_NAME_OPTIONS)[number]
  | typeof CUSTOM_SERVICE_ITEM_NAME_VALUE;

export type ServiceItemUnitOption =
  | ""
  | (typeof SERVICE_ITEM_UNIT_OPTIONS)[number]
  | typeof CUSTOM_SERVICE_ITEM_UNIT_VALUE;

export function getServiceItemNameOptions(category: ServiceItemCategory) {
  return category === "PART" ? PART_NAME_OPTIONS : CONSUMABLE_NAME_OPTIONS;
}

export function isStandardServiceItemName(
  category: ServiceItemCategory,
  value: string,
): boolean {
  return getServiceItemNameOptions(category).some((option) => option === value);
}

export function resolveServiceItemNameFormState(
  category: ServiceItemCategory,
  storedValue: string,
): { nameOption: ServiceItemNameOption; customName: string } {
  return isStandardServiceItemName(category, storedValue)
    ? { nameOption: storedValue as ServiceItemNameOption, customName: "" }
    : {
        nameOption: CUSTOM_SERVICE_ITEM_NAME_VALUE,
        customName: storedValue,
      };
}

export function resolveServiceItemUnitFormState(storedValue: string): {
  unitOption: ServiceItemUnitOption;
  customUnit: string;
} {
  return SERVICE_ITEM_UNIT_OPTIONS.some((option) => option === storedValue)
    ? { unitOption: storedValue as ServiceItemUnitOption, customUnit: "" }
    : {
        unitOption: CUSTOM_SERVICE_ITEM_UNIT_VALUE,
        customUnit: storedValue,
      };
}

export function resolveServiceItemNameValue(
  option: ServiceItemNameOption,
  customValue: string,
): string | null {
  if (option === "") {
    return null;
  }

  return option === CUSTOM_SERVICE_ITEM_NAME_VALUE
    ? customValue.trim() || null
    : option;
}

export function resolveServiceItemUnitValue(
  option: ServiceItemUnitOption,
  customValue: string,
): string | null {
  if (option === "") {
    return null;
  }

  return option === CUSTOM_SERVICE_ITEM_UNIT_VALUE
    ? customValue.trim() || null
    : option;
}
