"use client";

import { useState } from "react";
import {
  BatteryCharging,
  CarFront,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Fuel,
  Gauge,
  Wrench,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  getQuickAddActions,
  type QuickAddAction,
  type QuickAddVehicle,
} from "@/lib/quick-add";
import { getVehiclePowertrainLabel } from "@/lib/vehicle-labels";

const ACTION_ICONS = {
  FUEL: Fuel,
  CHARGING: BatteryCharging,
  MAINTENANCE: ClipboardList,
  REPAIR: Wrench,
  OBSERVATION: Gauge,
} as const;

const ACTION_HINTS = {
  FUEL: "记录加油金额、油量和里程",
  CHARGING: "记录充电电量、费用和 SOC",
  MAINTENANCE: "记录保养项目与费用",
  REPAIR: "记录维修项目与费用",
  OBSERVATION: "记录仪表里程、油量或电量、续航",
} as const;

function ActionLink({
  action,
  onNavigate,
}: {
  action: QuickAddAction;
  onNavigate: () => void;
}) {
  const Icon = ACTION_ICONS[action.type];

  return (
    <Link
      className="border-border bg-surface hover:border-primary hover:bg-primary-soft focus-visible:ring-primary-ring flex min-h-16 items-center gap-3 rounded-xl border px-4 py-3 transition-colors outline-none focus-visible:ring-2"
      href={action.href}
      onClick={onNavigate}
    >
      <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-foreground block font-medium">
          {action.label}
        </span>
        <span className="text-muted-foreground block text-xs">
          {ACTION_HINTS[action.type]}
        </span>
      </span>
      <ChevronRight
        aria-hidden="true"
        className="text-subtle-foreground size-4 shrink-0"
      />
    </Link>
  );
}

/**
 * Navigation shortcut only. Vehicles come from the existing ACL-filtered
 * query; each action opens the existing create dialog on the vehicle page.
 */
export function QuickAddDialog({
  onOpenChange,
  open,
  vehicles,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  vehicles: QuickAddVehicle[];
}) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const onlyVehicle = vehicles.length === 1 ? vehicles[0] : null;
  const selectedVehicle =
    onlyVehicle ??
    vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ??
    null;

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setSelectedVehicleId(null);
    }

    onOpenChange(nextOpen);
  }

  function closeAfterNavigate() {
    handleOpenChange(false);
  }

  return (
    <Dialog
      description={
        selectedVehicle
          ? `为「${selectedVehicle.name}」选择要记录的内容。`
          : "选择要记录的车辆。"
      }
      onOpenChange={handleOpenChange}
      open={open}
      title="记一笔"
    >
      {vehicles.length === 0 ? (
        <div className="border-border bg-surface-soft rounded-xl border border-dashed p-5 text-center">
          <CarFront
            aria-hidden="true"
            className="text-subtle-foreground mx-auto size-8"
          />
          <p className="text-foreground mt-3 font-medium">暂无可记录的车辆</p>
          <p className="text-muted-foreground mt-1 text-sm">
            只有使用中的授权车辆可以快速记录。
          </p>
          <Link
            className="text-primary mt-4 inline-block text-sm font-medium underline-offset-4 hover:underline"
            href="/dashboard/vehicles"
            onClick={closeAfterNavigate}
          >
            查看车辆
          </Link>
        </div>
      ) : selectedVehicle ? (
        <div className="space-y-3">
          {onlyVehicle ? null : (
            <Button
              className="-ml-3"
              onClick={() => setSelectedVehicleId(null)}
              variant="ghost"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              重新选择车辆
            </Button>
          )}
          <ul className="space-y-2">
            {getQuickAddActions(selectedVehicle).map((action) => (
              <li key={action.type}>
                <ActionLink action={action} onNavigate={closeAfterNavigate} />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <ul className="space-y-2">
          {vehicles.map((vehicle) => (
            <li key={vehicle.id}>
              <button
                className="border-border bg-surface hover:border-primary hover:bg-primary-soft focus-visible:ring-primary-ring flex min-h-16 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2"
                onClick={() => setSelectedVehicleId(vehicle.id)}
                type="button"
              >
                <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
                  <CarFront aria-hidden="true" className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-foreground block truncate font-medium">
                    {vehicle.name}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    {getVehiclePowertrainLabel(vehicle.powertrain)}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="text-subtle-foreground size-4 shrink-0"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
