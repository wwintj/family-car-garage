import type { BusinessDate } from "./business-date";
import type {
  ReminderDirectionName,
  ReminderStatusName,
} from "./maintenance-reminders";
import type { MaintenancePlanDto } from "./maintenance-types";

export type NotificationDto = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
  vehicleId: string;
};

export type ReminderRecordDto = {
  id: string;
  vehicleId: string;
  vehicleName: string;
  itemName: string;
  direction: ReminderDirectionName;
  dueDate: BusinessDate | null;
  dueKm: string | null;
  offsetValue: number;
  scheduledOn: BusinessDate | null;
  status: ReminderStatusName;
  sentAt: string | null;
  cancelledAt: string | null;
};

export type JobRunDto = {
  id: string;
  trigger: "SCHEDULED" | "MANUAL";
  triggeredByName: string | null;
  status: "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED";
  startedAt: string;
  finishedAt: string | null;
  vehicleCount: number;
  failedVehicles: number;
  sent: number;
  notifications: number;
};

export type RemindersPageDto = {
  notifications: NotificationDto[];
  unreadCount: number;
  reminders: ReminderRecordDto[];
  /** Super admins only. */
  jobRuns: JobRunDto[] | null;
  canRunJob: boolean;
};

export type PlanItemDto = {
  vehicleId: string;
  vehicleName: string;
  ruleId: string;
  itemName: string;
  plan: MaintenancePlanDto;
  hasConflict: boolean;
};

export type CalendarDto = {
  month: string;
  today: BusinessDate;
  /** Due dates inside the month, by business date. */
  days: Record<BusinessDate, PlanItemDto[]>;
  /** Due date before the month and still open. */
  overdue: PlanItemDto[];
  /** Known only by mileage (no due date). */
  mileageOnly: PlanItemDto[];
  /** No basis yet: needs a baseline, a CBS update or odometer check. */
  unknown: PlanItemDto[];
  condition: PlanItemDto[];
  vehicleCount: number;
};

export type PartsHistoryEntryDto = {
  serviceRecordId: string;
  serviceTitle: string;
  occurredOn: BusinessDate;
  odometerKm: string | null;
  category: "PART" | "CONSUMABLE";
  quantity: string;
  unit: string;
  brand: string | null;
  modelNumber: string | null;
  partNumber: string | null;
  source: "SERVICE_PROVIDER" | "SELF_PURCHASED" | "UNKNOWN";
};

export type PartsHistoryDto = {
  vehicle: { id: string; name: string };
  parts: {
    name: string;
    partNumber: string | null;
    entries: PartsHistoryEntryDto[];
  }[];
  maintenance: {
    ruleId: string;
    itemName: string;
    entries: {
      eventId: string;
      kind: string;
      performedOn: BusinessDate | null;
      datePrecision: string;
      odometerKm: string | null;
      serviceRecordId: string | null;
    }[];
  }[];
};
