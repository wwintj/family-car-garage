"use client";

import { useEffect } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";

/**
 * Route-level error boundary. Shows a generic message only; server error
 * details are never rendered to the page.
 */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      console.error(error);
    }
  }, [error]);

  return (
    <div className="mx-auto w-full max-w-xl py-10">
      <section
        className="border-border bg-surface rounded-2xl border p-6 text-center shadow-sm sm:p-8"
        role="alert"
      >
        <span className="bg-danger-soft text-danger mx-auto flex size-12 items-center justify-center rounded-full">
          <TriangleAlert aria-hidden="true" className="size-6" />
        </span>
        <h1 className="text-foreground mt-4 text-xl font-semibold tracking-tight">
          页面暂时无法显示
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-6">
          加载数据时出现问题，请稍后重试。如果问题持续，请联系管理员。
        </p>
        {error.digest ? (
          <p className="text-subtle-foreground mt-2 text-xs">
            错误编号：{error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={() => reset()}>
            <RotateCcw aria-hidden="true" className="size-4" />
            重试
          </Button>
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/dashboard"
          >
            返回概览
          </Link>
        </div>
      </section>
    </div>
  );
}
