"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readServiceItemApiMessage } from "@/components/service-items/service-item-api";
import {
  emptyServiceItemForm,
  serviceItemPayload,
  ServiceItemFormFields,
} from "@/components/service-items/service-item-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import type { ServiceItemCategory } from "@/lib/service-item-types";

export function CreateServiceItemDialog({
  category,
  onOpenChange,
  open,
  serviceRecordId,
  vehicleId,
}: {
  category: ServiceItemCategory;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  serviceRecordId: string;
  vehicleId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(() => emptyServiceItemForm(category));
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const categoryLabel = category === "PART" ? "零件" : "耗材";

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
        `/api/vehicles/${vehicleId}/service-records/${serviceRecordId}/items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(serviceItemPayload(form)),
        },
      );
      const message = await readServiceItemApiMessage(
        response,
        `${categoryLabel}明细创建暂时不可用，请稍后重试`,
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success(`${categoryLabel}明细已添加`);
      router.refresh();
    } catch {
      setError(`${categoryLabel}明细创建暂时不可用，请稍后重试`);
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-3xl"
      description={`为当前维修保养记录添加${categoryLabel}明细。提交后只能由超级管理员追加更正版本。`}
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
            form="create-service-item-form"
            type="submit"
          >
            {isPending ? "正在提交…" : `添加${categoryLabel}`}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title={`新增${categoryLabel}`}
    >
      <form
        className="space-y-5"
        id="create-service-item-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <ServiceItemFormFields
          disabled={isPending}
          form={form}
          idPrefix="create-service-item"
          mode="create"
          onChange={setForm}
        />
      </form>
    </Dialog>
  );
}
