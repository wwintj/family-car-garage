"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import { readVehicleApiMessage } from "@/components/vehicles/vehicle-api";
import {
  EMPTY_VEHICLE_FORM,
  VehicleProfileFields,
  vehicleFormPayload,
} from "@/components/vehicles/vehicle-profile-fields";

export function CreateVehicleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_VEHICLE_FORM);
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
      const response = await fetch("/api/admin/vehicles", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...vehicleFormPayload(form),
          powertrain: form.powertrain,
        }),
      });
      const message = await readVehicleApiMessage(
        response,
        "车辆创建暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      setForm(EMPTY_VEHICLE_FORM);
      onOpenChange(false);
      toast.success("车辆创建成功");
      router.refresh();
    } catch {
      setError("车辆创建暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-2xl"
      description="录入车辆的基础资料。创建后可在详情页管理授权。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button disabled={isPending} form="create-vehicle-form" type="submit">
            {isPending ? "正在创建…" : "创建车辆"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="新增车辆"
    >
      <form
        className="space-y-5"
        id="create-vehicle-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <VehicleProfileFields
          form={form}
          idPrefix="create-vehicle"
          onChange={setForm}
        />
      </form>
    </Dialog>
  );
}
