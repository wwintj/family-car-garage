"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { readServiceApiMessage } from "@/components/service-records/service-record-api";
import {
  serviceRecordFormFromVersion,
  serviceRecordPayload,
  ServiceRecordFormFields,
} from "@/components/service-records/service-record-form-fields";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import type { ServiceRecordVersionDto } from "@/lib/service-record-types";

export function CorrectServiceRecordDialog({
  currentVersion,
  onOpenChange,
  open,
  recordId,
  vehicleId,
}: {
  currentVersion: ServiceRecordVersionDto;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  recordId: string;
  vehicleId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(() =>
    serviceRecordFormFromVersion(currentVersion),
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
        `/api/admin/vehicles/${vehicleId}/service-records/${recordId}/corrections`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...serviceRecordPayload(form, "correction"),
            correctionReason,
          }),
        },
      );
      const message = await readServiceApiMessage(
        response,
        "维修保养记录更正暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);
      toast.success("维修保养记录已更正");
      router.refresh();
    } catch {
      setError("维修保养记录更正暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-3xl"
      description="更正会追加完整的新版本，原版本保持不变。"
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
            form="correct-service-record-form"
            type="submit"
          >
            {isPending ? "正在提交…" : "提交更正"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="更正维修保养记录"
    >
      <form
        className="space-y-5"
        id="correct-service-record-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <ServiceRecordFormFields
          disabled={isPending}
          form={form}
          idPrefix="correct-service"
          mode="correction"
          onChange={setForm}
        />
        <div className="space-y-2">
          <label
            className="text-foreground text-sm font-medium"
            htmlFor="service-correction-reason"
          >
            更正原因
          </label>
          <Textarea
            disabled={isPending}
            id="service-correction-reason"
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
