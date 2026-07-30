import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(
        "border-border bg-surface text-foreground placeholder:text-subtle-foreground focus-visible:border-primary focus-visible:ring-primary-ring disabled:bg-surface-soft disabled:text-muted-foreground aria-invalid:border-danger min-h-28 w-full resize-y rounded-lg border px-3 py-2 text-base transition-colors outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-70 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
