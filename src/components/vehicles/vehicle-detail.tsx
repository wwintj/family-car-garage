"use client";

import { useState } from "react";
import {
  ArrowLeft,
  BatteryCharging,
  KeyRound,
  Pencil,
  RotateCcw,
  Archive,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button, buttonVariants } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast-provider";
import { EditVehicleDialog } from "@/components/vehicles/edit-vehicle-dialog";
import { ManageVehicleAccessDialog } from "@/components/vehicles/manage-vehicle-access-dialog";
import { readVehicleApiMessage } from "@/components/vehicles/vehicle-api";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  getVehiclePowertrainLabel,
  getVehicleStatusLabel,
} from "@/lib/vehicle-labels";
import type {
  VehicleAccessUserDto,
  VehicleDetailDto,
} from "@/lib/vehicle-types";
import { cn } from "@/lib/utils";

export function VehicleDetail({
  accessUsers,
  canManage,
  vehicle,
}: {
  accessUsers: VehicleAccessUserDto[];
  canManage: boolean;
  vehicle: VehicleDetailDto;
}) {
  const router = useRouter();
  const toast = useToast();
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isAccessOpen, setIsAccessOpen] = useState(false);
  const [isStatusConfirmOpen, setIsStatusConfirmOpen] = useState(false);
  const [isStatusPending, setIsStatusPending] = useState(false);
  const nextStatus = vehicle.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE";

  async function updateStatus() {
    if (isStatusPending) {
      return;
    }

    setIsStatusPending(true);

    try {
      const response = await fetch(`/api/admin/vehicles/${vehicle.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "set-status",
          status: nextStatus,
        }),
      });
      const message = await readVehicleApiMessage(
        response,
        "车辆状态更新暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        toast.error(message);
        return;
      }

      setIsStatusConfirmOpen(false);

      if (message === "车辆状态未发生变化") {
        toast.info(message);
      } else {
        toast.success(nextStatus === "ARCHIVED" ? "车辆已归档" : "车辆已恢复");
        router.refresh();
      }
    } catch {
      toast.error("车辆状态更新暂时不可用，请稍后重试");
    } finally {
      setIsStatusPending(false);
    }
  }

  const details = [
    ["名称", vehicle.name],
    ["品牌", vehicle.brand],
    ["型号", vehicle.model],
    ["年份", vehicle.modelYear?.toString() ?? "未填写"],
    ["车牌", vehicle.licensePlate ?? "未填写"],
    ["VIN", vehicle.vin ?? "未填写"],
    ["动力类型", getVehiclePowertrainLabel(vehicle.powertrain)],
    ["颜色", vehicle.color ?? "未填写"],
    ["购买日期", vehicle.purchaseDate ?? "未填写"],
    ["状态", getVehicleStatusLabel(vehicle.status)],
  ] as const;

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href="/dashboard/vehicles"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆列表
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground min-w-0 text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {vehicle.name}
            </h1>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2 break-words">
            {vehicle.brand} {vehicle.model}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setIsEditOpen(true)} variant="outline">
              <Pencil aria-hidden="true" className="size-4" />
              编辑
            </Button>
            <Button
              onClick={() => setIsStatusConfirmOpen(true)}
              variant={vehicle.status === "ACTIVE" ? "danger" : "outline"}
            >
              {vehicle.status === "ACTIVE" ? (
                <Archive aria-hidden="true" className="size-4" />
              ) : (
                <RotateCcw aria-hidden="true" className="size-4" />
              )}
              {vehicle.status === "ACTIVE" ? "归档" : "恢复"}
            </Button>
            <Button onClick={() => setIsAccessOpen(true)} variant="outline">
              <KeyRound aria-hidden="true" className="size-4" />
              授权管理
            </Button>
          </div>
        ) : null}
      </header>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">能源记录</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              查看加油、充电记录及其更正版本历史。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/energy`}
          >
            <BatteryCharging aria-hidden="true" className="size-4" />
            能源记录
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">
              维修与保养
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              查看维修、保养记录及其完整更正历史。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/service`}
          >
            <Wrench aria-hidden="true" className="size-4" />
            维修与保养
          </Link>
        </div>
      </section>

      <section
        aria-labelledby="vehicle-base-information"
        className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7"
      >
        <h2
          className="text-foreground text-lg font-semibold"
          id="vehicle-base-information"
        >
          基础资料
        </h2>
        <dl className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div className="min-w-0" key={label}>
              <dt className="text-muted-foreground text-sm">{label}</dt>
              <dd className="text-foreground mt-1 break-words">{value}</dd>
            </div>
          ))}
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-muted-foreground text-sm">备注</dt>
            <dd className="text-foreground mt-1 break-words whitespace-pre-wrap">
              {vehicle.notes ?? "未填写"}
            </dd>
          </div>
        </dl>
      </section>

      {isEditOpen ? (
        <EditVehicleDialog
          onOpenChange={setIsEditOpen}
          open={isEditOpen}
          vehicle={vehicle}
        />
      ) : null}
      {isAccessOpen ? (
        <ManageVehicleAccessDialog
          onOpenChange={setIsAccessOpen}
          open={isAccessOpen}
          users={accessUsers}
          vehicleId={vehicle.id}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel={vehicle.status === "ACTIVE" ? "确认归档" : "确认恢复"}
        description={
          vehicle.status === "ACTIVE"
            ? "归档后车辆仍保留历史资料，不会删除。"
            : "恢复后车辆将重新显示为使用中。"
        }
        isPending={isStatusPending}
        onConfirm={() => void updateStatus()}
        onOpenChange={(open) => {
          if (!isStatusPending) {
            setIsStatusConfirmOpen(open);
          }
        }}
        open={isStatusConfirmOpen}
        title={vehicle.status === "ACTIVE" ? "归档车辆" : "恢复车辆"}
        variant={vehicle.status === "ACTIVE" ? "danger" : "default"}
      />
    </div>
  );
}
