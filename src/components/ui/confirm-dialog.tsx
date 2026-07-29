"use client";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

export type ConfirmDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "default" | "danger";
  isPending?: boolean;
  onConfirm: () => void;
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "确认",
  cancelLabel = "取消",
  variant = "default",
  isPending = false,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog
      description={description}
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            className="max-w-full whitespace-normal"
            data-dialog-initial-focus
            disabled={isPending}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            {cancelLabel}
          </Button>
          <Button
            className="max-w-full whitespace-normal"
            disabled={isPending}
            onClick={() => {
              if (!isPending) {
                onConfirm();
              }
            }}
            variant={variant === "danger" ? "danger" : "default"}
          >
            {confirmLabel}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title={title}
    />
  );
}
