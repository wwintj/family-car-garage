"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readEnergyApiMessage } from "@/components/energy-records/energy-record-api";
import {
  energyRecordFormFromVersion,
  energyRecordPayload,
  EnergyRecordFormFields,
} from "@/components/energy-records/energy-record-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import type {
  EnergyRecordType,
  EnergyRecordVersionDto,
} from "@/lib/energy-record-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

export function CorrectEnergyRecordDialog({
  currentVersion,
  type,
  vehicleId,
  recordId,
  powertrain,
  open,
  onOpenChange,
}: {
  currentVersion: EnergyRecordVersionDto;
  type: EnergyRecordType;
  vehicleId: string;
  recordId: string;
  powertrain: VehiclePowertrain;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(() =>
    energyRecordFormFromVersion(currentVersion, powertrain),
  );
  const [correctionReason, setCorrectionReason] = useState("");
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
      const response = await fetch(
        `/api/admin/vehicles/${vehicleId}/energy-records/${recordId}/corrections`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...energyRecordPayload(type, form, "correction"),
            correctionReason,
          }),
        },
      );
      const message = await readEnergyApiMessage(
        response,
        "能源记录更正暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success("能源记录已更正");
      router.refresh();
    } catch {
      setError("能源记录更正暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-3xl"
      description={`记录类型：${type === "FUEL" ? "加油" : "充电"}。更正会追加完整的新版本，原版本保持不变。`}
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
            form="correct-energy-record-form"
            type="submit"
          >
            {isPending ? "正在提交…" : "提交更正"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="更正记录"
    >
      <form
        className="space-y-5"
        id="correct-energy-record-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <EnergyRecordFormFields
          disabled={isPending}
          form={form}
          idPrefix="correct-energy"
          mode="correction"
          onChange={setForm}
          powertrain={powertrain}
          type={type}
        />
        <div className="space-y-2">
          <label
            className="text-foreground text-sm font-medium"
            htmlFor="correction-reason"
          >
            更正原因
          </label>
          <Textarea
            disabled={isPending}
            id="correction-reason"
            maxLength={500}
            onChange={(event) => setCorrectionReason(event.target.value)}
            required
            value={correctionReason}
          />
        </div>
      </form>
    </Dialog>
  );
}
