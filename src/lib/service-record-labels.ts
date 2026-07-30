import type { ServiceRecordType } from "@/lib/service-record-types";

const SERVICE_TYPE_LABELS: Record<ServiceRecordType, string> = {
  MAINTENANCE: "保养",
  REPAIR: "维修",
};

export function getServiceRecordTypeLabel(type: ServiceRecordType): string {
  return SERVICE_TYPE_LABELS[type];
}
