import type {
  CostBasis,
  CostCategory,
  CostReport,
  CostSource,
} from "./cost-report";
import type { EfficiencyAverage } from "./energy-efficiency";
import type { VehiclePowertrain, VehicleStatus } from "./vehicle-types";

export type CostVehicleDto = {
  id: string;
  name: string;
  powertrain: VehiclePowertrain;
  status: VehicleStatus;
};

export type CostComparisonDto = {
  vehicleId: string;
  name: string;
  status: VehicleStatus;
  cash: string;
  consumption: string;
  estimated: string;
  unknownCount: number;
  km: string | null;
  kmConflict: boolean;
  perKm: string | null;
  perKmWithEstimate: string | null;
  fuel: EfficiencyAverage;
  electric: EfficiencyAverage;
};

export type CostPageDto = {
  basis: CostBasis;
  periodLabel: string;
  year: string;
  month: string | null;
  vehicleId: string | null;
  years: string[];
  vehicles: CostVehicleDto[];
  report: CostReport;
  /** The other basis' total for the same filter, for the side-by-side note. */
  otherBasisTotal: string;
  comparison: CostComparisonDto[];
  trendGranularity: "month" | "year";
  truncated: boolean;
};

export type CostExportRow = {
  date: string;
  endDate: string;
  vehicle: string;
  category: CostCategory;
  source: CostSource;
  title: string;
  amount: string | null;
  fullAmount: string | null;
  estimated: boolean;
};

export type ExpenseCategoryName =
  | "INSURANCE"
  | "PARKING"
  | "TOLL"
  | "CAR_WASH"
  | "INSPECTION"
  | "TAX_FEE"
  | "FINE"
  | "ACCESSORY"
  | "OTHER";

export type ExpenseVersionDto = {
  versionNumber: number;
  category: ExpenseCategoryName;
  title: string;
  amount: string | null;
  paidOn: string | null;
  occurredOn: string;
  coverageStart: string | null;
  coverageEnd: string | null;
  payee: string | null;
  attachment: { id: string; name: string } | null;
  notes: string | null;
  isVoided: boolean;
  correctionReason: string | null;
  createdByName: string;
  createdAt: string;
};

export type ExpenseDto = {
  id: string;
  latest: ExpenseVersionDto;
  history: ExpenseVersionDto[];
};

export type ExpensePageDto = {
  vehicle: { id: string; name: string; status: "ACTIVE" | "ARCHIVED" };
  canCorrect: boolean;
  today: string;
  expenses: ExpenseDto[];
  attachments: { id: string; name: string }[];
};
