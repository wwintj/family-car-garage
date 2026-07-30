import { getVehicleStatusLabel } from "@/lib/vehicle-labels";
import type { VehicleStatus } from "@/lib/vehicle-types";
import { cn } from "@/lib/utils";

export function VehicleStatusBadge({ status }: { status: VehicleStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-1 text-xs font-medium",
        status === "ACTIVE"
          ? "bg-success-soft text-success"
          : "bg-surface-soft text-muted-foreground",
      )}
    >
      {getVehicleStatusLabel(status)}
    </span>
  );
}
