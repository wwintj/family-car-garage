"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { CreateServiceItemDialog } from "@/components/service-items/create-service-item-dialog";
import { ServiceItemCard } from "@/components/service-items/service-item-card";
import { Button } from "@/components/ui/button";
import { formatServiceItemCost } from "@/lib/service-item-format";
import type {
  ServiceItemCategory,
  ServiceItemSectionDto,
} from "@/lib/service-item-types";
import type { VehicleStatus } from "@/lib/vehicle-types";

export function ServiceItemSection({
  section,
  serviceRecordId,
  vehicleId,
  vehicleStatus,
}: {
  section: ServiceItemSectionDto;
  serviceRecordId: string;
  vehicleId: string;
  vehicleStatus: VehicleStatus;
}) {
  const [createCategory, setCreateCategory] =
    useState<ServiceItemCategory | null>(null);
  const canCreate = vehicleStatus === "ACTIVE";

  return (
    <section aria-labelledby="service-items-heading" className="mt-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            className="text-foreground text-xl font-semibold"
            id="service-items-heading"
          >
            零件与耗材
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            明细费用仅作拆分记录，不会自动修改维修保养总费用。
          </p>
        </div>
        {canCreate ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => setCreateCategory("PART")} variant="outline">
              <Plus aria-hidden="true" className="size-4" />
              新增零件
            </Button>
            <Button onClick={() => setCreateCategory("CONSUMABLE")}>
              <Plus aria-hidden="true" className="size-4" />
              新增耗材
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div className="border-border bg-surface-soft rounded-xl border p-4">
          <p className="text-muted-foreground text-sm">明细数量</p>
          <p className="text-foreground mt-1 text-2xl font-semibold tracking-tight">
            {section.summary.count}
          </p>
        </div>
        <div className="border-border bg-surface-soft rounded-xl border p-4">
          <p className="text-muted-foreground text-sm">已填写明细费用小计</p>
          <p className="text-primary mt-1 text-2xl font-semibold tracking-tight">
            {section.summary.totalCost === null
              ? "暂无"
              : formatServiceItemCost(section.summary.totalCost)}
          </p>
        </div>
      </div>

      {!canCreate ? (
        <p className="border-border bg-surface-soft text-muted-foreground mt-5 rounded-xl border p-4 text-sm">
          该车辆已归档，只能查看已有零件与耗材明细。
        </p>
      ) : null}

      {section.items.length === 0 ? (
        <div className="border-border bg-surface mt-5 rounded-xl border border-dashed p-8 text-center">
          <p className="text-foreground font-medium">暂无零件与耗材明细</p>
          {canCreate ? (
            <p className="text-muted-foreground mt-2 text-sm">
              可使用上方按钮录入第一条明细。
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {section.items.map((item) => (
            <ServiceItemCard
              item={item}
              key={item.id}
              serviceRecordId={serviceRecordId}
              vehicleId={vehicleId}
            />
          ))}
        </div>
      )}

      {createCategory ? (
        <CreateServiceItemDialog
          category={createCategory}
          onOpenChange={(open) => {
            if (!open) {
              setCreateCategory(null);
            }
          }}
          open
          serviceRecordId={serviceRecordId}
          vehicleId={vehicleId}
        />
      ) : null}
    </section>
  );
}
