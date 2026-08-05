"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readServiceItemApiMessage } from "@/components/service-items/service-item-api";
import {
  serviceItemFormFromVersion,
  serviceItemPayload,
  ServiceItemFormFields,
} from "@/components/service-items/service-item-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import type { ServiceItemVersionDto } from "@/lib/service-item-types";

export function CorrectServiceItemDialog({
  currentVersion,
  itemId,
  onOpenChange,
  open,
  serviceRecordId,
  vehicleId,
}: {
  currentVersion: ServiceItemVersionDto;
  itemId: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  serviceRecordId: string;
  vehicleId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(() =>
    serviceItemFormFromVersion(currentVersion),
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
        `/api/admin/vehicles/${vehicleId}/service-records/${serviceRecordId}/items/${itemId}/corrections`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...serviceItemPayload(form),
            correctionReason,
          }),
        },
      );
      const message = await readServiceItemApiMessage(
        response,
        "零件或耗材明细更正暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success("零件或耗材明细已更正");
      router.refresh();
    } catch {
      setError("零件或耗材明细更正暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-3xl"
      description="更正会追加完整的新版本，原版本和明细 Parent 保持不变。"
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
            form="correct-service-item-form"
            type="submit"
          >
            {isPending ? "正在提交…" : "提交更正"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="更正零件或耗材明细"
    >
      <form
        className="space-y-5"
        id="correct-service-item-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <ServiceItemFormFields
          disabled={isPending}
          form={form}
          idPrefix="correct-service-item"
          mode="correction"
          onChange={setForm}
        />
        <div className="space-y-2">
          <label
            className="text-foreground text-sm font-medium"
            htmlFor="service-item-correction-reason"
          >
            更正原因
          </label>
          <Textarea
            disabled={isPending}
            id="service-item-correction-reason"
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
