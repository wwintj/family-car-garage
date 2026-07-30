import { CarFront } from "lucide-react";
import Link from "next/link";

import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import { getVehiclePowertrainLabel } from "@/lib/vehicle-labels";
import type { VehicleListItemDto } from "@/lib/vehicle-types";

export function VehicleList({ vehicles }: { vehicles: VehicleListItemDto[] }) {
  if (vehicles.length === 0) {
    return (
      <div className="border-border bg-surface rounded-xl border px-6 py-12 text-center shadow-sm">
        <span className="bg-primary-soft text-primary mx-auto flex size-11 items-center justify-center rounded-xl">
          <CarFront aria-hidden="true" className="size-5" />
        </span>
        <h2 className="text-foreground mt-4 font-semibold">暂无可查看的车辆</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          车辆创建并授权后会显示在这里。
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {vehicles.map((vehicle) => (
        <Link
          className="border-border bg-surface hover:border-primary/40 focus-visible:ring-primary-ring min-w-0 rounded-xl border p-5 shadow-sm transition-colors outline-none focus-visible:ring-2"
          href={`/dashboard/vehicles/${vehicle.id}`}
          key={vehicle.id}
        >
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-foreground truncate text-lg font-semibold">
                {vehicle.name}
              </h2>
              <p className="text-muted-foreground mt-1 truncate text-sm">
                {vehicle.brand} {vehicle.model}
              </p>
            </div>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              ["动力", getVehiclePowertrainLabel(vehicle.powertrain)],
              ["年份", vehicle.modelYear?.toString() ?? "未填写"],
              ["车牌", vehicle.licensePlate ?? "未填写"],
              ["创建日期", vehicle.createdAt],
            ].map(([label, value]) => (
              <div className="min-w-0" key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-foreground mt-1 truncate font-medium">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </Link>
      ))}
    </div>
  );
}
