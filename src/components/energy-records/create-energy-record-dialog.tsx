"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readEnergyApiMessage } from "@/components/energy-records/energy-record-api";
import {
  emptyEnergyRecordForm,
  energyRecordPayload,
  EnergyRecordFormFields,
} from "@/components/energy-records/energy-record-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import type { EnergyRecordType } from "@/lib/energy-record-types";
import type { TariffDto } from "@/lib/tariff-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

export function CreateEnergyRecordDialog({
  type,
  vehicleId,
  powertrain,
  open,
  onOpenChange,
  tariffs = [],
}: {
  type: EnergyRecordType;
  vehicleId: string;
  powertrain: VehiclePowertrain;
  tariffs?: readonly TariffDto[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(emptyEnergyRecordForm);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const typeLabel = type === "FUEL" ? "加油" : "充电";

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
      const response = await fetch(
        `/api/vehicles/${vehicleId}/energy-records`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(energyRecordPayload(type, form, "create")),
        },
      );
      const message = await readEnergyApiMessage(
        response,
        `${typeLabel}记录创建暂时不可用，请稍后重试`,
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      setForm(emptyEnergyRecordForm());
      onOpenChange(false);
      toast.success(`${typeLabel}记录已添加`);
      router.refresh();
    } catch {
      setError(`${typeLabel}记录创建暂时不可用，请稍后重试`);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-3xl"
      description={`为当前车辆录入一条正式${typeLabel}记录。提交后只能通过追加版本更正。`}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button
            disabled={isPending}
            form="create-energy-record-form"
            type="submit"
          >
            {isPending ? "正在提交…" : `添加${typeLabel}记录`}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title={`新增${typeLabel}记录`}
    >
      <form
        id="create-energy-record-form"
        onSubmit={handleSubmit}
        className="space-y-5"
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <EnergyRecordFormFields
          disabled={isPending}
          form={form}
          idPrefix="create-energy"
          mode="create"
          onChange={setForm}
          powertrain={powertrain}
          tariffs={type === "CHARGING" ? tariffs : []}
          type={type}
        />
      </form>
    </Dialog>
  );
}

export function CreateFuelRecordDialog(
  props: Omit<React.ComponentProps<typeof CreateEnergyRecordDialog>, "type">,
) {
  return <CreateEnergyRecordDialog {...props} type="FUEL" />;
}

export function CreateChargingRecordDialog(
  props: Omit<React.ComponentProps<typeof CreateEnergyRecordDialog>, "type">,
) {
  return <CreateEnergyRecordDialog {...props} type="CHARGING" />;
}
