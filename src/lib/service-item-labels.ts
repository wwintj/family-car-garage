import type {
  ServiceItemCategory,
  ServiceItemSource,
} from "@/lib/service-item-types";

const CATEGORY_LABELS: Record<ServiceItemCategory, string> = {
  PART: "零件",
  CONSUMABLE: "耗材",
};

const SOURCE_LABELS: Record<ServiceItemSource, string> = {
  SERVICE_PROVIDER: "维修厂提供",
  SELF_PURCHASED: "自行购买",
  UNKNOWN: "未填写",
};

export function getServiceItemCategoryLabel(
  category: ServiceItemCategory,
): string {
  return CATEGORY_LABELS[category];
}

export function getServiceItemSourceLabel(source: ServiceItemSource): string {
  return SOURCE_LABELS[source];
}
