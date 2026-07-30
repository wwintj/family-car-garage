"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CreateVehicleDialog } from "@/components/vehicles/create-vehicle-dialog";
import { VehicleList } from "@/components/vehicles/vehicle-list";
import type { UserRole } from "@/lib/role-labels";
import type { VehicleListItemDto } from "@/lib/vehicle-types";

export function VehicleManagement({
  initialVehicles,
  role,
}: {
  initialVehicles: VehicleListItemDto[];
  role: UserRole;
}) {
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const canManage = role === "SUPER_ADMIN";

  return (
    <div className="mx-auto w-full max-w-7xl">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            车辆管理
          </h1>
          <p className="text-muted-foreground mt-2 text-sm leading-6 sm:text-base">
            查看家庭车辆的基础资料和当前状态。
          </p>
        </div>
        {canManage ? (
          <Button
            className="w-full sm:w-auto"
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus aria-hidden="true" className="size-4" />
            新增车辆
          </Button>
        ) : null}
      </header>

      <section aria-label="车辆列表" className="mt-8">
        <VehicleList vehicles={initialVehicles} />
      </section>

      {isCreateOpen ? (
        <CreateVehicleDialog
          onOpenChange={setIsCreateOpen}
          open={isCreateOpen}
        />
      ) : null}
    </div>
  );
}
