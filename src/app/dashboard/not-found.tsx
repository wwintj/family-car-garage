import { SearchX } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

/**
 * Same message for "does not exist" and "no access", matching the existing
 * vehicle ACL policy of answering 404 without revealing existence.
 */
export default function DashboardNotFound() {
  return (
    <div className="mx-auto w-full max-w-xl py-10">
      <section className="border-border bg-surface rounded-2xl border p-6 text-center shadow-sm sm:p-8">
        <span className="bg-surface-soft text-muted-foreground mx-auto flex size-12 items-center justify-center rounded-full">
          <SearchX aria-hidden="true" className="size-6" />
        </span>
        <h1 className="text-foreground mt-4 text-xl font-semibold tracking-tight">
          找不到这条内容
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-6">
          它可能不存在，或者你没有查看权限。
        </p>
        <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
          <Link className={buttonVariants()} href="/dashboard/vehicles">
            查看车辆
          </Link>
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
