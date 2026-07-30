import { CarFront, CircleCheck, ShieldCheck, UserRound } from "lucide-react";
import Link from "next/link";

import { DashboardNotice } from "@/components/dashboard/dashboard-notice";
import { buttonVariants } from "@/components/ui/button";
import { getRoleLabel } from "@/lib/role-labels";
import { cn } from "@/lib/utils";

import { requireDashboardUser } from "./_lib/dashboard-auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    notice?: string | string[];
  }>;
}) {
  const { user } = await requireDashboardUser();
  const requestedNotice = (await searchParams).notice;
  const notice =
    typeof requestedNotice === "string" ? requestedNotice : undefined;

  const statusCards = [
    {
      label: "当前账户",
      value: user.displayName,
      icon: UserRound,
      iconClassName: "bg-primary-soft text-primary",
    },
    {
      label: "当前权限",
      value: getRoleLabel(user.role),
      icon: ShieldCheck,
      iconClassName: "bg-primary-soft text-primary",
    },
    {
      label: "系统状态",
      value: "运行正常",
      icon: CircleCheck,
      iconClassName: "bg-success-soft text-success",
    },
  ] as const;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <DashboardNotice notice={notice} />
      <header>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight break-words sm:text-3xl">
          欢迎回来，{user.displayName}
        </h1>
        <p className="text-muted-foreground mt-2 text-sm leading-6 sm:text-base">
          这里是家庭车辆管理系统的管理中心。
        </p>
      </header>

      <section
        aria-label="账户与系统状态"
        className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-3"
      >
        {statusCards.map((card) => {
          const Icon = card.icon;

          return (
            <article
              className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm"
              key={card.label}
            >
              <div
                className={`flex size-10 items-center justify-center rounded-lg ${card.iconClassName}`}
              >
                <Icon aria-hidden="true" className="size-5" />
              </div>
              <p className="text-muted-foreground mt-5 text-sm">{card.label}</p>
              <p className="text-foreground mt-1 truncate text-lg font-semibold">
                {card.value}
              </p>
            </article>
          );
        })}
      </section>

      <section className="border-border bg-surface mt-6 rounded-xl border p-6 shadow-sm sm:p-8">
        <div className="bg-primary-soft text-primary flex size-11 items-center justify-center rounded-xl">
          <CarFront aria-hidden="true" className="size-5" />
        </div>
        <h2 className="text-foreground mt-5 text-lg font-semibold">
          车辆管理已启用
        </h2>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
          你可以查看车辆主档、状态和授权范围。
        </p>
        <Link
          className={cn(buttonVariants(), "mt-5")}
          href="/dashboard/vehicles"
        >
          进入车辆管理
        </Link>
      </section>
    </div>
  );
}
