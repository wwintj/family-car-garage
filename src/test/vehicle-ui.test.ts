import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const shell = readSource("src/components/dashboard/dashboard-shell.tsx");
const management = readSource("src/components/vehicles/vehicle-management.tsx");
const list = readSource("src/components/vehicles/vehicle-list.tsx");
const detail = readSource("src/components/vehicles/vehicle-detail.tsx");
const createDialog = readSource(
  "src/components/vehicles/create-vehicle-dialog.tsx",
);
const editDialog = readSource(
  "src/components/vehicles/edit-vehicle-dialog.tsx",
);
const accessDialog = readSource(
  "src/components/vehicles/manage-vehicle-access-dialog.tsx",
);
const dialogs = [createDialog, editDialog, accessDialog].join("\n");

describe("vehicle navigation and responsive list", () => {
  it("shows vehicles to every role while keeping users super-admin-only", () => {
    expect(shell).toContain('href: "/dashboard/vehicles"');
    expect(shell).toContain('label: "车辆管理"');
    expect(shell).toContain('roles: ["SUPER_ADMIN", "FAMILY_ADMIN", "MEMBER"]');
    expect(shell).toContain('href: "/dashboard/users"');
    expect(shell).toContain('roles: ["SUPER_ADMIN"]');
  });

  it("only exposes vehicle creation to super admins", () => {
    expect(management).toContain('role === "SUPER_ADMIN"');
    expect(management).toContain("新增车辆");
    expect(management).toContain("{canManage ? (");
  });

  it("uses responsive cards rather than a compressed table", () => {
    expect(list).toContain("grid gap-4 md:grid-cols-2 xl:grid-cols-3");
    expect(list).toContain("<Link");
    expect(list).toContain("VehicleStatusBadge");
    expect(list).not.toContain("<table");

    for (const label of ["动力", "年份", "车牌"]) {
      expect(list).toContain(label);
    }
  });
});

describe("vehicle detail and dialogs", () => {
  it("keeps management actions behind the super-admin flag", () => {
    expect(detail).toContain("{canManage ? (");

    for (const action of ["编辑", "归档", "恢复", "授权管理"]) {
      expect(detail).toContain(action);
    }
  });

  it("shows every approved detail field", () => {
    for (const field of [
      "名称",
      "品牌",
      "型号",
      "年份",
      "车牌",
      "VIN",
      "动力类型",
      "颜色",
      "购买日期",
      "备注",
      "状态",
    ]) {
      expect(detail).toContain(field);
    }
  });

  it("uses the shared dialogs with pending and inline errors", () => {
    expect(dialogs.match(/<Dialog/g)).toHaveLength(3);
    expect(dialogs.match(/if \(isPending\)/g)).toHaveLength(3);
    expect(dialogs.match(/isPending=\{isPending\}/g)).toHaveLength(3);
    expect(dialogs.match(/<InlineAlert/g)).toHaveLength(3);
    expect(dialogs.match(/router\.refresh\(\)/g)).toHaveLength(3);
    expect(dialogs).not.toMatch(/localStorage|sessionStorage|alert\(/);
  });

  it("creates with all fields and edits without powertrain or status", () => {
    expect(createDialog).toContain("powertrain: form.powertrain");
    expect(editDialog).toContain('action: "update-profile"');
    expect(editDialog).toContain("powertrainReadOnly");
    expect(editDialog).not.toContain("status:");
  });

  it("uses ConfirmDialog for archive and restore without DELETE", () => {
    expect(detail).toContain("<ConfirmDialog");
    expect(detail).toContain('"归档车辆"');
    expect(detail).toContain("归档后车辆仍保留历史资料，不会删除。");
    expect(detail).toContain('"恢复车辆"');
    expect(detail).not.toContain('method: "DELETE"');
  });

  it("lists only provided non-super-admin users as checkboxes", () => {
    expect(accessDialog).toContain('type="checkbox"');
    expect(accessDialog).toContain("user.username");
    expect(accessDialog).toContain("user.displayName");
    expect(accessDialog).toContain("getRoleLabel(user.role)");
    expect(accessDialog).toContain("getUserStatusLabel(user.status)");
    expect(accessDialog).toContain('action: "set-access"');
    expect(accessDialog).not.toContain("SUPER_ADMIN");
  });
});
