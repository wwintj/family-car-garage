import * as React from "react";

import { cn } from "@/lib/utils";

function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "border-border bg-surface text-foreground focus-visible:border-primary focus-visible:ring-primary-ring disabled:bg-surface-soft disabled:text-muted-foreground aria-invalid:border-danger flex h-11 w-full rounded-lg border px-3 py-2 text-base transition-colors outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-70 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Select };
