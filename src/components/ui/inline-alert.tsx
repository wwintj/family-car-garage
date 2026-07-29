import { CircleAlert, CircleCheck } from "lucide-react";

import { cn } from "@/lib/utils";

type InlineAlertProps = {
  message: string;
  variant: "success" | "error";
};

function InlineAlert({ message, variant }: InlineAlertProps) {
  const isError = variant === "error";
  const Icon = isError ? CircleAlert : CircleCheck;

  return (
    <div
      aria-atomic="true"
      aria-live={isError ? "assertive" : "polite"}
      className={cn(
        "flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm leading-5",
        isError
          ? "border-danger/20 bg-danger-soft text-danger"
          : "border-success/20 bg-success-soft text-success",
      )}
      role="status"
    >
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export { InlineAlert };
