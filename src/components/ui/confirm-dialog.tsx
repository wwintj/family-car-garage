"use client";

import { useEffect, useId, useRef } from "react";

import { Button } from "@/components/ui/button";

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
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const isPendingRef = useRef(isPending);
  const onOpenChangeRef = useRef(onOpenChange);

  useEffect(() => {
    isPendingRef.current = isPending;
  }, [isPending]);

  useEffect(() => {
    onOpenChangeRef.current = onOpenChange;
  }, [onOpenChange]);

  useEffect(() => {
    if (!open) {
      return;
    }

    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusFrame = window.requestAnimationFrame(() => {
      if (!cancelButtonRef.current?.disabled) {
        cancelButtonRef.current?.focus();
      } else {
        dialogRef.current?.focus();
      }
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (!isPendingRef.current) {
          event.preventDefault();
          onOpenChangeRef.current(false);
        }

        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusableElements = [
        cancelButtonRef.current,
        confirmButtonRef.current,
      ].filter(
        (element): element is HTMLButtonElement =>
          element !== null && !element.disabled,
      );

      if (focusableElements.length === 0) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocusedRef.current?.focus();
      previouslyFocusedRef.current = null;
    };
  }, [open]);

  if (!open) {
    return null;
  }

  function requestClose() {
    if (!isPending) {
      onOpenChange(false);
    }
  }

  return (
    <div
      className="bg-foreground/35 fixed inset-0 z-[80] flex items-center justify-center p-4 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      <div
        aria-describedby={description ? descriptionId : undefined}
        aria-labelledby={titleId}
        aria-modal="true"
        className="border-border bg-surface max-h-[calc(100dvh-32px)] w-full max-w-md overflow-y-auto rounded-2xl border p-5 shadow-xl sm:p-6"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
      >
        <h2
          className="text-foreground text-lg font-semibold tracking-tight break-words"
          id={titleId}
        >
          {title}
        </h2>
        {description ? (
          <p
            className="text-muted-foreground mt-2 text-sm leading-6 break-words"
            id={descriptionId}
          >
            {description}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            className="max-w-full whitespace-normal"
            disabled={isPending}
            onClick={requestClose}
            ref={cancelButtonRef}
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
            ref={confirmButtonRef}
            variant={variant === "danger" ? "danger" : "default"}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
