"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readServiceApiMessage } from "@/components/service-records/service-record-api";
import {
  emptyServiceRecordForm,
  serviceRecordPayload,
  ServiceRecordFormFields,
} from "@/components/service-records/service-record-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import type { ServiceRecordType } from "@/lib/service-record-types";

export function CreateServiceRecordDialog({
  onOpenChange,
  open,
  type,
  vehicleId,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  type: ServiceRecordType;
  vehicleId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(() => emptyServiceRecordForm(type));
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const typeLabel = type === "MAINTENANCE" ? "保养" : "维修";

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
        `/api/vehicles/${vehicleId}/service-records`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(serviceRecordPayload(form, "create")),
        },
      );
      const message = await readServiceApiMessage(
        response,
        `${typeLabel}记录创建暂时不可用，请稍后重试`,
      );

      if (!response.ok) {
        setError(message);
        return;
      }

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
            form="create-service-record-form"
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
        className="space-y-5"
        id="create-service-record-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <ServiceRecordFormFields
          disabled={isPending}
          form={form}
          idPrefix="create-service"
          mode="create"
          onChange={setForm}
        />
      </form>
    </Dialog>
  );
}
