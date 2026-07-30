import { describe, expect, it } from "vitest";

import {
  calculateVehicleAccessChanges,
  canManageVehicles,
  canViewAllVehicles,
  type VehicleActor,
} from "@/server/vehicles/vehicle-management-policy";

const superAdmin: VehicleActor = {
  id: "admin",
  role: "SUPER_ADMIN",
  status: "ACTIVE",
  mustChangePassword: false,
};

describe("vehicle authorization policy", () => {
  it("only lets super admins view every vehicle", () => {
    expect(canViewAllVehicles("SUPER_ADMIN")).toBe(true);
    expect(canViewAllVehicles("FAMILY_ADMIN")).toBe(false);
    expect(canViewAllVehicles("MEMBER")).toBe(false);
  });

  it("only lets active initialized super admins manage vehicles", () => {
    expect(canManageVehicles(superAdmin)).toBe(true);
    expect(canManageVehicles({ ...superAdmin, role: "FAMILY_ADMIN" })).toBe(
      false,
    );
    expect(canManageVehicles({ ...superAdmin, role: "MEMBER" })).toBe(false);
    expect(canManageVehicles({ ...superAdmin, status: "DISABLED" })).toBe(
      false,
    );
    expect(canManageVehicles({ ...superAdmin, mustChangePassword: true })).toBe(
      false,
    );
  });

  it("calculates deterministic grants and revocations", () => {
    expect(
      calculateVehicleAccessChanges(
        ["member-2", "member-1"],
        ["member-2", "member-3"],
      ),
    ).toEqual({
      grantedUserIds: ["member-3"],
      revokedUserIds: ["member-1"],
    });
  });
});
