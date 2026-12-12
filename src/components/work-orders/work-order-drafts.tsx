"use client";

import { useState } from "react";
import { ClipboardPen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { sendJsonRequest } from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatBusinessDateTime } from "@/lib/business-time";
import type { WorkOrderDraftSummaryDto } from "@/lib/work-order-types";

/**
 * Entry to multi-item work orders: open drafts of this vehicle and a button
 * that starts a new one. A draft can be saved and finished later or by
 * another family member with access.
 */
export function WorkOrderDrafts({
  vehicleId,
  drafts,
  canCreate,
}: {
  vehicleId: string;
  drafts: WorkOrderDraftSummaryDto[];
  canCreate: boolean;
}) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setError(null);
    setIsPending(true);
    const result = await sendJsonRequest<{ draftId: string }>(
      `/api/vehicles/${encodeURIComponent(vehicleId)}/work-order-drafts`,
      "POST",
      {},
      "暂时无法新建工单，请稍后重试",
    );
    setIsPending(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    router.push(
      `/dashboard/vehicles/${vehicleId}/work-orders/${result.data.draftId}`,
    );
  }

  if (!canCreate && drafts.length === 0) return null;

  return (
    <section
      aria-labelledby="work-order-drafts"
      className="border-border bg-surface mt-6 rounded-xl border p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-foreground font-semibold" id="work-order-drafts">
            维修工单
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            一张工单可以同时记录多项明细、工时、库存领用、保养完成和附件，提交时一次写入。
          </p>
        </div>
        {canCreate ? (
          <Button disabled={isPending} onClick={() => void create()}>
            <ClipboardPen aria-hidden="true" className="size-4" />
            {isPending ? "正在新建…" : "新建维修工单"}
          </Button>
        ) : null}
      </div>
      {error ? (
        <div className="mt-3">
          <InlineAlert message={error} variant="error" />
        </div>
      ) : null}
      {drafts.length > 0 ? (
        <ul className="mt-4 space-y-2">
          {drafts.map((draft) => (
            <li key={draft.id}>
              <Link
                className="border-border hover:bg-surface-soft flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
                href={`/dashboard/vehicles/${vehicleId}/work-orders/${draft.id}`}
              >
                <span className="text-foreground font-medium">
                  草稿：{draft.title}
                </span>
                <span className="text-muted-foreground">
                  {draft.updatedByName} 保存于{" "}
                  {formatBusinessDateTime(draft.updatedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
