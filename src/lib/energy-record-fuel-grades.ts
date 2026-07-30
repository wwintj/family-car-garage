import type { VehiclePowertrain } from "@/lib/vehicle-types";

export const GASOLINE_FUEL_GRADES = [
  "89#汽油",
  "92#汽油",
  "95#汽油",
  "98#汽油",
  "101#汽油",
] as const;

export const DIESEL_FUEL_GRADES = [
  "0#柴油",
  "-10#柴油",
  "-20#柴油",
  "-35#柴油",
] as const;

export const OTHER_FUEL_GRADE = "OTHER" as const;

export type StandardFuelGrade =
  (typeof GASOLINE_FUEL_GRADES)[number] | (typeof DIESEL_FUEL_GRADES)[number];

export type FuelGradeFormOption =
  "" | StandardFuelGrade | typeof OTHER_FUEL_GRADE;

export type FuelGradeFormState = {
  fuelGradeOption: FuelGradeFormOption;
  customFuelGrade: string;
};

export function getFuelGradeOptions(
  powertrain: VehiclePowertrain,
): readonly StandardFuelGrade[] {
  return powertrain === "DIESEL" ? DIESEL_FUEL_GRADES : GASOLINE_FUEL_GRADES;
}

export function isStandardFuelGrade(
  powertrain: VehiclePowertrain,
  value: string,
): value is StandardFuelGrade {
  return getFuelGradeOptions(powertrain).some((option) => option === value);
}

export function resolveFuelGradeFormState(
  powertrain: VehiclePowertrain,
  storedValue: string | null,
): FuelGradeFormState {
  if (storedValue === null) {
    return {
      fuelGradeOption: "",
      customFuelGrade: "",
    };
  }

  if (isStandardFuelGrade(powertrain, storedValue)) {
    return {
      fuelGradeOption: storedValue,
      customFuelGrade: "",
    };
  }

  return {
    fuelGradeOption: OTHER_FUEL_GRADE,
    customFuelGrade: storedValue,
  };
}

export function resolveFuelGradeValue(
  option: FuelGradeFormOption,
  customValue: string,
): string | null {
  if (option === "") {
    return null;
  }

  return option === OTHER_FUEL_GRADE ? customValue.trim() || null : option;
}
