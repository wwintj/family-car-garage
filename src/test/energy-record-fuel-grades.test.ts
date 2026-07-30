import { describe, expect, it } from "vitest";

import {
  DIESEL_FUEL_GRADES,
  GASOLINE_FUEL_GRADES,
  getFuelGradeOptions,
  isStandardFuelGrade,
  OTHER_FUEL_GRADE,
  resolveFuelGradeFormState,
  resolveFuelGradeValue,
} from "@/lib/energy-record-fuel-grades";

describe("energy record fuel grade options", () => {
  it("returns the approved gasoline and diesel options", () => {
    expect(getFuelGradeOptions("GASOLINE")).toEqual(GASOLINE_FUEL_GRADES);
    expect(getFuelGradeOptions("HYBRID")).toEqual(GASOLINE_FUEL_GRADES);
    expect(getFuelGradeOptions("PLUG_IN_HYBRID")).toEqual(GASOLINE_FUEL_GRADES);
    expect(getFuelGradeOptions("RANGE_EXTENDED")).toEqual(GASOLINE_FUEL_GRADES);
    expect(getFuelGradeOptions("DIESEL")).toEqual(DIESEL_FUEL_GRADES);
  });

  it("maps empty, standard, and custom form values without persisting the sentinel", () => {
    expect(resolveFuelGradeValue("", "ignored")).toBeNull();
    expect(resolveFuelGradeValue("95#汽油", "ignored")).toBe("95#汽油");
    expect(resolveFuelGradeValue(OTHER_FUEL_GRADE, "  E10 95#  ")).toBe(
      "E10 95#",
    );
    expect(resolveFuelGradeValue(OTHER_FUEL_GRADE, "   ")).toBeNull();
    expect(resolveFuelGradeValue(OTHER_FUEL_GRADE, "任意油号")).not.toBe(
      OTHER_FUEL_GRADE,
    );
  });

  it("recognizes historical non-standard values as custom without rewriting them", () => {
    expect(resolveFuelGradeFormState("GASOLINE", null)).toEqual({
      fuelGradeOption: "",
      customFuelGrade: "",
    });
    expect(resolveFuelGradeFormState("GASOLINE", "98#汽油")).toEqual({
      fuelGradeOption: "98#汽油",
      customFuelGrade: "",
    });
    expect(resolveFuelGradeFormState("GASOLINE", "98号汽油")).toEqual({
      fuelGradeOption: OTHER_FUEL_GRADE,
      customFuelGrade: "98号汽油",
    });
    expect(isStandardFuelGrade("DIESEL", "-10#柴油")).toBe(true);
    expect(isStandardFuelGrade("DIESEL", "95#汽油")).toBe(false);
  });
});
