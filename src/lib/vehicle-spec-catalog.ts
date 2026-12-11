import type { VehiclePowertrain } from "@/lib/vehicle-types";

export const VEHICLE_SPEC_SCOPES = ["ORIGINAL", "CURRENT"] as const;
export type VehicleSpecScope = (typeof VEHICLE_SPEC_SCOPES)[number];

export const VEHICLE_SPEC_SCOPE_LABELS: Record<VehicleSpecScope, string> = {
  ORIGINAL: "原厂",
  CURRENT: "当前",
};

export const VEHICLE_SPEC_SOURCES = [
  "MANUAL",
  "VIN_DECODE",
  "DOCUMENT",
  "SERVICE_RECORD",
  "OTHER",
] as const;
export type VehicleSpecSource = (typeof VEHICLE_SPEC_SOURCES)[number];

export const VEHICLE_SPEC_SOURCE_LABELS: Record<VehicleSpecSource, string> = {
  MANUAL: "手动填写",
  VIN_DECODE: "VIN 解析",
  DOCUMENT: "资料或铭牌",
  SERVICE_RECORD: "维修记录",
  OTHER: "其他",
};

export const VEHICLE_SPEC_CONFIRMATIONS = ["CONFIRMED", "UNCONFIRMED"] as const;
export type VehicleSpecConfirmation =
  (typeof VEHICLE_SPEC_CONFIRMATIONS)[number];

export const VEHICLE_SPEC_CONFIRMATION_LABELS: Record<
  VehicleSpecConfirmation,
  string
> = {
  CONFIRMED: "已确认",
  UNCONFIRMED: "待核实",
};

export const VEHICLE_SPEC_GROUPS = [
  "GENERAL",
  "ENGINE",
  "ELECTRIC",
  "CHASSIS",
  "FLUIDS",
  "CUSTOM",
] as const;
export type VehicleSpecGroup = (typeof VEHICLE_SPEC_GROUPS)[number];

export const VEHICLE_SPEC_GROUP_LABELS: Record<VehicleSpecGroup, string> = {
  GENERAL: "基本信息",
  ENGINE: "发动机与燃油",
  ELECTRIC: "电驱与电池",
  CHASSIS: "底盘与轮胎",
  FLUIDS: "油液",
  CUSTOM: "自定义参数",
};

export type VehicleSpecValueType = "TEXT" | "NUMBER" | "DATE";

export type VehicleSpecDefinition = {
  key: string;
  label: string;
  group: Exclude<VehicleSpecGroup, "CUSTOM">;
  valueType: VehicleSpecValueType;
  /** Allowed units; empty means the value has no unit. First is default. */
  units: readonly string[];
  /** Powertrains the field applies to; omitted means all. */
  powertrains?: readonly VehiclePowertrain[];
  placeholder?: string;
};

const COMBUSTION: readonly VehiclePowertrain[] = [
  "GASOLINE",
  "DIESEL",
  "HYBRID",
  "PLUG_IN_HYBRID",
  "RANGE_EXTENDED",
];
const ELECTRIFIED: readonly VehiclePowertrain[] = [
  "BATTERY_ELECTRIC",
  "PLUG_IN_HYBRID",
  "HYBRID",
  "RANGE_EXTENDED",
];

export const VEHICLE_SPEC_CATALOG: readonly VehicleSpecDefinition[] = [
  {
    key: "market",
    label: "销售地区",
    group: "GENERAL",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：中国大陆",
  },
  {
    key: "productionDate",
    label: "生产日期",
    group: "GENERAL",
    valueType: "DATE",
    units: [],
  },
  {
    key: "chassisCode",
    label: "底盘代号",
    group: "GENERAL",
    valueType: "TEXT",
    units: [],
  },
  {
    key: "bodyType",
    label: "车身形式",
    group: "GENERAL",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：四门轿车",
  },
  {
    key: "seats",
    label: "座位数",
    group: "GENERAL",
    valueType: "NUMBER",
    units: ["座"],
  },
  {
    key: "curbWeight",
    label: "整备质量",
    group: "GENERAL",
    valueType: "NUMBER",
    units: ["kg"],
  },
  {
    key: "transmission",
    label: "变速箱",
    group: "GENERAL",
    valueType: "TEXT",
    units: [],
  },
  {
    key: "driveType",
    label: "驱动方式",
    group: "GENERAL",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：后驱",
  },
  {
    key: "engineModel",
    label: "发动机型号",
    group: "ENGINE",
    valueType: "TEXT",
    units: [],
    powertrains: COMBUSTION,
  },
  {
    key: "displacement",
    label: "排量",
    group: "ENGINE",
    valueType: "NUMBER",
    units: ["L", "mL"],
    powertrains: COMBUSTION,
  },
  {
    key: "fuelTankCapacity",
    label: "油箱容积",
    group: "ENGINE",
    valueType: "NUMBER",
    units: ["L"],
    powertrains: COMBUSTION,
  },
  {
    key: "recommendedFuelGrade",
    label: "建议燃油标号",
    group: "ENGINE",
    valueType: "TEXT",
    units: [],
    powertrains: COMBUSTION,
  },
  {
    key: "motorModel",
    label: "电机型号",
    group: "ELECTRIC",
    valueType: "TEXT",
    units: [],
    powertrains: ELECTRIFIED,
  },
  {
    key: "motorPower",
    label: "电机功率",
    group: "ELECTRIC",
    valueType: "NUMBER",
    units: ["kW"],
    powertrains: ELECTRIFIED,
  },
  {
    key: "batteryCapacity",
    label: "电池容量",
    group: "ELECTRIC",
    valueType: "NUMBER",
    units: ["kWh"],
    powertrains: ELECTRIFIED,
  },
  {
    key: "batteryType",
    label: "电池类型",
    group: "ELECTRIC",
    valueType: "TEXT",
    units: [],
    powertrains: ELECTRIFIED,
    placeholder: "例如：磷酸铁锂",
  },
  {
    key: "ratedRange",
    label: "标称续航",
    group: "ELECTRIC",
    valueType: "NUMBER",
    units: ["km"],
    powertrains: ELECTRIFIED,
  },
  {
    key: "tireSizeFront",
    label: "前轮胎规格",
    group: "CHASSIS",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：225/45 R18",
  },
  {
    key: "tireSizeRear",
    label: "后轮胎规格",
    group: "CHASSIS",
    valueType: "TEXT",
    units: [],
  },
  {
    key: "wheelSizeFront",
    label: "前轮毂规格",
    group: "CHASSIS",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：18x8J ET34",
  },
  {
    key: "wheelSizeRear",
    label: "后轮毂规格",
    group: "CHASSIS",
    valueType: "TEXT",
    units: [],
  },
  {
    key: "tirePressureFront",
    label: "前胎建议胎压",
    group: "CHASSIS",
    valueType: "NUMBER",
    units: ["bar", "kPa", "psi"],
  },
  {
    key: "tirePressureRear",
    label: "后胎建议胎压",
    group: "CHASSIS",
    valueType: "NUMBER",
    units: ["bar", "kPa", "psi"],
  },
  {
    key: "engineOilSpec",
    label: "机油规格",
    group: "FLUIDS",
    valueType: "TEXT",
    units: [],
    powertrains: COMBUSTION,
  },
  {
    key: "engineOilCapacity",
    label: "机油容量",
    group: "FLUIDS",
    valueType: "NUMBER",
    units: ["L"],
    powertrains: COMBUSTION,
  },
  {
    key: "coolantSpec",
    label: "冷却液规格",
    group: "FLUIDS",
    valueType: "TEXT",
    units: [],
  },
  {
    key: "brakeFluidSpec",
    label: "制动液规格",
    group: "FLUIDS",
    valueType: "TEXT",
    units: [],
    placeholder: "例如：DOT 4",
  },
];

export const CUSTOM_SPEC_KEY_PATTERN = /^custom\.[a-z0-9]{1,24}$/;
export const MAX_SPECS_PER_SCOPE = 100;

export function getVehicleSpecDefinition(
  key: string,
): VehicleSpecDefinition | null {
  return (
    VEHICLE_SPEC_CATALOG.find((definition) => definition.key === key) ?? null
  );
}

export function isCustomSpecKey(key: string): boolean {
  return CUSTOM_SPEC_KEY_PATTERN.test(key);
}

export function isSpecApplicableToPowertrain(
  definition: VehicleSpecDefinition,
  powertrain: VehiclePowertrain,
): boolean {
  return !definition.powertrains || definition.powertrains.includes(powertrain);
}

export function listSpecDefinitionsForPowertrain(
  powertrain: VehiclePowertrain,
): VehicleSpecDefinition[] {
  return VEHICLE_SPEC_CATALOG.filter((definition) =>
    isSpecApplicableToPowertrain(definition, powertrain),
  );
}

const NUMBER_PATTERN = /^\d{1,9}(?:\.\d{1,3})?$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateOnly(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/**
 * Validates a value and unit against the catalog. Returns an error message,
 * or null when valid. Custom keys accept any text and any short unit.
 */
export function validateSpecValue(
  key: string,
  value: string,
  unit: string | null,
): string | null {
  if (isCustomSpecKey(key)) {
    return unit !== null && unit.length > 20 ? "单位不能超过 20 个字符" : null;
  }

  const definition = getVehicleSpecDefinition(key);

  if (!definition) {
    return "参数不存在";
  }

  if (definition.valueType === "NUMBER" && !NUMBER_PATTERN.test(value)) {
    return `${definition.label}必须是非负数字，最多 3 位小数`;
  }

  if (definition.valueType === "DATE" && !isValidDateOnly(value)) {
    return `${definition.label}必须是有效日期（YYYY-MM-DD）`;
  }

  if (definition.units.length === 0) {
    return unit === null ? null : `${definition.label}不需要单位`;
  }

  return unit !== null && definition.units.includes(unit)
    ? null
    : `${definition.label}的单位必须是 ${definition.units.join(" / ")}`;
}
