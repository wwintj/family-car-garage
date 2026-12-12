"use client";

import { useState } from "react";
import {
  Archive,
  ArrowLeft,
  BatteryCharging,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Cog,
  Gauge,
  KeyRound,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
  Wallet,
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
  formatDecimal,
  formatEnergyDateTime,
} from "@/lib/energy-record-format";
import {
  getVehiclePowertrainLabel,
  getVehicleStatusLabel,
} from "@/lib/vehicle-labels";
import type {
  VehicleAccessUserDto,
  VehicleDetailDto,
} from "@/lib/vehicle-types";
import { cn } from "@/lib/utils";
import { VIN_REGION_LABELS, analyzeVin, describeVinAnalysis } from "@/lib/vin";

export type VehicleOdometerSummary = {
  value: string;
  observedAt: string;
  needsReview: boolean;
} | null;

export function VehicleDetail({
  accessUsers,
  canManage,
  vehicle,
  odometer = null,
  onlineVinDecoderAvailable = false,
}: {
  accessUsers: VehicleAccessUserDto[];
  canManage: boolean;
  vehicle: VehicleDetailDto;
  odometer?: VehicleOdometerSummary;
  onlineVinDecoderAvailable?: boolean;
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
            <h2 className="text-foreground text-lg font-semibold">
              里程与状态
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {odometer
                ? `当前里程 ${formatDecimal(odometer.value)} km（${formatEnergyDateTime(odometer.observedAt)}）`
                : "汇总手动读数和各类记录中的里程、电量、续航。"}
            </p>
            {odometer?.needsReview ? (
              <p className="text-danger mt-1 text-sm font-medium">
                最新里程存在冲突，待确认
              </p>
            ) : null}
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/odometer`}
          >
            <Gauge aria-hidden="true" className="size-4" />
            里程与状态
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">技术档案</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              原厂参数与当前配置、来源和确认状态。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/profile`}
          >
            <ClipboardList aria-hidden="true" className="size-4" />
            技术档案
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">
              质保与套餐
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              厂家质保、延保、保养套餐剩余次数和索赔。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/warranty`}
          >
            <ShieldCheck aria-hidden="true" className="size-4" />
            质保与套餐
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">改装</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              改装计划、原厂与当前配置对比、施工和安装记录。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/modifications`}
          >
            <Sparkles aria-hidden="true" className="size-4" />
            改装
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">保养计划</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              保养规则、下次日期和里程、历史补录。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/maintenance`}
          >
            <CalendarClock aria-hidden="true" className="size-4" />
            保养计划
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">
              零部件履历
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              维修记录里的零件和耗材、保养完成记录，按项目汇总。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/parts`}
          >
            <Cog aria-hidden="true" className="size-4" />
            零部件履历
          </Link>
        </div>
      </section>

      <section className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-foreground text-lg font-semibold">资料</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              手册、保养资料、私有附件和保养规则草稿。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/documents`}
          >
            <BookOpen aria-hidden="true" className="size-4" />
            资料
          </Link>
        </div>
      </section>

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
            <h2 className="text-foreground text-lg font-semibold">其他费用</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              保险、停车、通行费、年检等；全部费用汇总在费用中心。
            </p>
          </div>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href={`/dashboard/vehicles/${vehicle.id}/expenses`}
          >
            <Wallet aria-hidden="true" className="size-4" />
            其他费用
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
          {vehicle.vin ? (
            <VinAnalysisBlock
              modelYear={vehicle.modelYear}
              onlineVinDecoderAvailable={onlineVinDecoderAvailable}
              vin={vehicle.vin}
            />
          ) : null}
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

function VinAnalysisBlock({
  vin,
  modelYear,
  onlineVinDecoderAvailable,
}: {
  vin: string;
  modelYear: number | null;
  onlineVinDecoderAvailable: boolean;
}) {
  const analysis = analyzeVin(vin, { modelYear });

  return (
    <div className="min-w-0 sm:col-span-2">
      <dt className="text-muted-foreground text-sm">VIN 结构检查</dt>
      <dd className="text-foreground mt-1 space-y-1 text-sm">
        {analysis.valid ? (
          <p>
            WMI {analysis.wmi}
            {analysis.region
              ? ` · 地区大区：${VIN_REGION_LABELS[analysis.region]}`
              : ""}
          </p>
        ) : null}
        {describeVinAnalysis(analysis).map((note) => (
          <p key={note}>{note}</p>
        ))}
        <p className="text-muted-foreground">
          {onlineVinDecoderAvailable
            ? "仅检查 VIN 结构，不代表品牌或车型信息。"
            : "仅检查 VIN 结构，不代表品牌或车型信息。暂无可用的在线 VIN 解析服务，请在技术档案中手动填写参数。"}
        </p>
      </dd>
    </div>
  );
}
