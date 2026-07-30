"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import { readVehicleApiMessage } from "@/components/vehicles/vehicle-api";
import {
  VehicleProfileFields,
  vehicleFormPayload,
  type VehicleFormState,
} from "@/components/vehicles/vehicle-profile-fields";
import type { VehicleDetailDto } from "@/lib/vehicle-types";

export function EditVehicleDialog({
  onOpenChange,
  open,
  vehicle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicle: VehicleDetailDto;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<VehicleFormState>({
    name: vehicle.name,
    brand: vehicle.brand,
    model: vehicle.model,
    modelYear: vehicle.modelYear?.toString() ?? "",
    licensePlate: vehicle.licensePlate ?? "",
    vin: vehicle.vin ?? "",
    powertrain: vehicle.powertrain,
    color: vehicle.color ?? "",
    purchaseDate: vehicle.purchaseDate ?? "",
    notes: vehicle.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (!isPending) {
      onOpenChange(nextOpen);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(`/api/admin/vehicles/${vehicle.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "update-profile",
          ...vehicleFormPayload(form),
        }),
      });
      const message = await readVehicleApiMessage(
        response,
        "车辆资料更新暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);

      if (message === "车辆资料未发生变化") {
        toast.info(message);
      } else {
        toast.success("车辆资料已更新");
        router.refresh();
      }
    } catch {
      setError("车辆资料更新暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-2xl"
      description="动力类型和车辆状态不在基础资料编辑中修改。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button disabled={isPending} form="edit-vehicle-form" type="submit">
            {isPending ? "正在保存…" : "保存修改"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="编辑车辆"
    >
      <form
        className="space-y-5"
        id="edit-vehicle-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <VehicleProfileFields
          form={form}
          idPrefix="edit-vehicle"
          onChange={setForm}
          powertrainReadOnly
        />
      </form>
    </Dialog>
  );
}
