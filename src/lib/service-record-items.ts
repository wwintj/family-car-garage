import type { ServiceRecordType } from "@/lib/service-record-types";

export const MAINTENANCE_ITEM_OPTIONS = [
  "常规保养",
  "更换机油",
  "更换机油滤芯",
  "更换空气滤芯",
  "更换空调滤芯",
  "更换燃油滤芯",
  "更换火花塞",
  "更换刹车油",
  "更换防冻液",
  "更换变速箱油",
  "轮胎换位/动平衡",
  "更换轮胎",
  "更换蓄电池",
  "车辆检测",
] as const;

export const REPAIR_ITEM_OPTIONS = [
  "发动机维修",
  "变速箱维修",
  "制动系统维修",
  "转向系统维修",
  "悬挂系统维修",
  "轮胎/轮毂维修",
  "电气系统维修",
  "空调系统维修",
  "车身/喷漆",
  "玻璃维修",
  "内饰维修",
] as const;

export const CUSTOM_SERVICE_ITEM_VALUE = "OTHER" as const;

export type ServiceItemOption =
  | ""
  | (typeof MAINTENANCE_ITEM_OPTIONS)[number]
  | (typeof REPAIR_ITEM_OPTIONS)[number]
  | typeof CUSTOM_SERVICE_ITEM_VALUE;

export type ServiceItemFormState = {
  itemOption: ServiceItemOption;
  customItemTitle: string;
};

export function getServiceItemOptions(type: ServiceRecordType) {
  return type === "MAINTENANCE"
    ? MAINTENANCE_ITEM_OPTIONS
    : REPAIR_ITEM_OPTIONS;
}

export function isStandardServiceItem(
  type: ServiceRecordType,
  value: string,
): boolean {
  return getServiceItemOptions(type).some((option) => option === value);
}

export function resolveServiceItemFormState(
  type: ServiceRecordType,
  storedValue: string,
): ServiceItemFormState {
  if (isStandardServiceItem(type, storedValue)) {
    return {
      itemOption: storedValue as ServiceItemOption,
      customItemTitle: "",
    };
  }

  return {
    itemOption: CUSTOM_SERVICE_ITEM_VALUE,
    customItemTitle: storedValue,
  };
}

export function resolveServiceItemValue(
  option: ServiceItemOption,
  customValue: string,
): string | null {
  if (option === "") {
    return null;
  }

  return option === CUSTOM_SERVICE_ITEM_VALUE
    ? customValue.trim() || null
    : option;
}
