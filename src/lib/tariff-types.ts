import type { TariffBand, TariffKindName } from "./tariff-estimate";

export type TariffRateDto = {
  id: string;
  effectiveFrom: string;
  kind: TariffKindName;
  fixedPrice: string | null;
  bands: TariffBand[];
  note: string | null;
  createdAt: string;
  createdByName: string;
};

export type TariffDto = {
  id: string;
  name: string;
  notes: string | null;
  isArchived: boolean;
  rates: TariffRateDto[];
  /** Charging records priced with this tariff. */
  usageCount: number;
};

export type TariffPageDto = {
  tariffs: TariffDto[];
  canManage: boolean;
  today: string;
};
