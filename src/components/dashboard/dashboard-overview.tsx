import { CarFront, CircleDollarSign, Fuel, Wrench } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  formatDashboardDateTime,
  type DashboardRange,
} from "@/lib/dashboard-range";
import { formatCny } from "@/lib/energy-record-format";
import { getEnergyRecordTypeLabel } from "@/lib/energy-record-labels";
import { getServiceRecordTypeLabel } from "@/lib/service-record-labels";
import type { UserRole } from "@/lib/role-labels";
import { cn } from "@/lib/utils";
import type { DashboardOverview as DashboardOverviewDto } from "@/server/dashboard/dashboard-overview";

const RANGE_OPTIONS: Array<{
  label: string;
  value: DashboardRange;
  href: string;
}> = [
  { label: "本月", value: "month", href: "/dashboard?range=month" },
  { label: "本年度", value: "year", href: "/dashboard?range=year" },
  { label: "全部", value: "all", href: "/dashboard?range=all" },
];

function SummaryCard({
  icon: Icon,
  title,
  value,
  children,
}: {
  icon: typeof CarFront;
  title: string;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <article className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <span className="bg-primary-soft text-primary flex size-10 shrink-0 items-center justify-center rounded-xl">
          <Icon aria-hidden="true" className="size-5" />
        </span>
        <h2 className="text-muted-foreground text-sm font-medium">{title}</h2>
      </div>
      <p className="text-foreground mt-5 text-2xl font-semibold tracking-tight break-words">
        {value}
      </p>
      <div className="text-muted-foreground mt-3 text-sm leading-6">
        {children}
      </div>
    </article>
  );
}

function VehicleSummaries({ overview }: { overview: DashboardOverviewDto }) {
  return (
    <section aria-labelledby="vehicle-expenses-heading" className="mt-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2
            className="text-foreground text-xl font-semibold"
            id="vehicle-expenses-heading"
          >
            各车辆费用汇总
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {overview.periodLabel}，按合计费用从高到低排列。
          </p>
        </div>
      </div>

      <div className="border-border bg-surface mt-4 hidden overflow-hidden rounded-xl border shadow-sm md:block">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-surface-soft text-muted-foreground">
            <tr>
              <th className="w-[30%] px-5 py-3 font-medium">车辆</th>
              <th className="w-[16%] px-5 py-3 font-medium">状态</th>
              <th className="w-[18%] px-5 py-3 font-medium">能源费用</th>
              <th className="w-[18%] px-5 py-3 font-medium">维修保养</th>
              <th className="w-[18%] px-5 py-3 font-medium">合计</th>
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {overview.vehicleSummaries.map((vehicle) => (
              <tr key={vehicle.vehicleId}>
                <td className="px-5 py-4">
                  <Link
                    className="text-foreground hover:text-primary focus-visible:ring-primary-ring rounded-sm font-semibold outline-none focus-visible:ring-2"
                    href={`/dashboard/vehicles/${vehicle.vehicleId}`}
                  >
                    {vehicle.displayName}
                  </Link>
                </td>
                <td className="px-5 py-4">
                  <VehicleStatusBadge status={vehicle.status} />
                </td>
                <td className="text-foreground px-5 py-4">
                  {formatCny(vehicle.energyTotal)}
                </td>
                <td className="text-foreground px-5 py-4">
                  {formatCny(vehicle.serviceTotal)}
                </td>
                <td className="text-primary px-5 py-4 font-semibold">
                  {formatCny(vehicle.grandTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 grid gap-3 md:hidden">
        {overview.vehicleSummaries.map((vehicle) => (
          <Link
            className="border-border bg-surface focus-visible:ring-primary-ring min-w-0 rounded-xl border p-5 shadow-sm outline-none focus-visible:ring-2"
            href={`/dashboard/vehicles/${vehicle.vehicleId}`}
            key={vehicle.vehicleId}
          >
            <div className="flex min-w-0 items-start justify-between gap-3">
              <h3 className="text-foreground truncate font-semibold">
                {vehicle.displayName}
              </h3>
              <VehicleStatusBadge status={vehicle.status} />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">能源</dt>
                <dd className="text-foreground mt-1">
                  {formatCny(vehicle.energyTotal)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">维修保养</dt>
                <dd className="text-foreground mt-1">
                  {formatCny(vehicle.serviceTotal)}
                </dd>
              </div>
              <div className="border-border col-span-2 border-t pt-3">
                <dt className="text-muted-foreground">合计</dt>
                <dd className="text-primary mt-1 text-lg font-semibold">
                  {formatCny(vehicle.grandTotal)}
                </dd>
              </div>
            </dl>
          </Link>
        ))}
      </div>
    </section>
  );
}

function RecentRecords({ overview }: { overview: DashboardOverviewDto }) {
  return (
    <div className="mt-8 grid min-w-0 gap-6 lg:grid-cols-2">
      <section aria-labelledby="recent-energy-heading" className="min-w-0">
        <h2
          className="text-foreground text-xl font-semibold"
          id="recent-energy-heading"
        >
          最近能源记录
        </h2>
        {overview.recentEnergyRecords.length === 0 ? (
          <div className="border-border bg-surface text-muted-foreground mt-4 rounded-xl border px-5 py-10 text-center text-sm shadow-sm">
            所选时间范围内暂无能源记录
          </div>
        ) : (
          <div className="mt-4 grid gap-3">
            {overview.recentEnergyRecords.map((record) => (
              <Link
                className="border-border bg-surface hover:border-primary/40 focus-visible:ring-primary-ring min-w-0 rounded-xl border p-4 shadow-sm outline-none focus-visible:ring-2"
                href={record.href}
                key={record.recordId}
              >
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {record.vehicleDisplayName}
                    </p>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {getEnergyRecordTypeLabel(record.type)} ·{" "}
                      {record.quantityText ?? "数量未填写"}
                    </p>
                  </div>
                  <VehicleStatusBadge status={record.vehicleStatus} />
                </div>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
                  <time className="text-muted-foreground text-sm">
                    {formatDashboardDateTime(record.occurredAt)}
                  </time>
                  <span className="text-primary font-semibold">
                    {record.totalCost === null
                      ? "费用未填写"
                      : formatCny(record.totalCost)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="recent-service-heading" className="min-w-0">
        <h2
          className="text-foreground text-xl font-semibold"
          id="recent-service-heading"
        >
          最近维修保养
        </h2>
        {overview.recentServiceRecords.length === 0 ? (
          <div className="border-border bg-surface text-muted-foreground mt-4 rounded-xl border px-5 py-10 text-center text-sm shadow-sm">
            所选时间范围内暂无维修保养记录
          </div>
        ) : (
          <div className="mt-4 grid gap-3">
            {overview.recentServiceRecords.map((record) => (
              <Link
                className="border-border bg-surface hover:border-primary/40 focus-visible:ring-primary-ring min-w-0 rounded-xl border p-4 shadow-sm outline-none focus-visible:ring-2"
                href={record.href}
                key={record.recordId}
              >
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {record.title}
                    </p>
                    <p className="text-muted-foreground mt-1 truncate text-sm">
                      {record.vehicleDisplayName} ·{" "}
                      {getServiceRecordTypeLabel(record.type)}
                    </p>
                  </div>
                  <VehicleStatusBadge status={record.vehicleStatus} />
                </div>
                <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
                  <time className="text-muted-foreground text-sm">
                    {formatDashboardDateTime(record.occurredAt)}
                  </time>
                  <span className="text-primary font-semibold">
                    {formatCny(record.totalCost)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function DashboardOverview({
  maintenanceTodo,
  overview,
  role,
}: {
  /** Maintenance to-do list (M6), rendered right under the header. */
  maintenanceTodo?: React.ReactNode;
  overview: DashboardOverviewDto;
  role: UserRole;
}) {
  const hasVehicles = overview.vehicles.total > 0;

  return (
    <div className="mx-auto w-full max-w-7xl">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            概览
          </h1>
          <p className="text-muted-foreground mt-2 text-sm leading-6 sm:text-base">
            查看家庭车辆的能源支出、维修保养费用和最近记录。
          </p>
        </div>
        <nav
          aria-label="概览时间范围"
          className="border-border bg-surface grid grid-cols-3 rounded-lg border p-1 shadow-sm"
        >
          {RANGE_OPTIONS.map((option) => {
            const isCurrent = overview.range === option.value;

            return (
              <Link
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-primary-ring rounded-md px-4 py-2 text-center text-sm font-medium outline-none focus-visible:ring-2",
                  isCurrent
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-primary-soft hover:text-primary",
                )}
                href={option.href}
                key={option.value}
              >
                {option.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {maintenanceTodo}

      <p className="text-muted-foreground mt-6 text-sm">
        当前统计范围：{overview.periodLabel}
      </p>

      <section
        aria-label="概览汇总"
        className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <SummaryCard
          icon={CarFront}
          title="车辆总数"
          value={overview.vehicles.total.toString()}
        >
          启用 {overview.vehicles.active} · 归档 {overview.vehicles.archived}
        </SummaryCard>
        <SummaryCard
          icon={Fuel}
          title="能源费用"
          value={formatCny(overview.expenses.energyTotal)}
        >
          加油 {formatCny(overview.expenses.fuel)}（{overview.recordCounts.fuel}{" "}
          次）
          <br />
          充电 {formatCny(overview.expenses.charging)}（
          {overview.recordCounts.charging} 次）
        </SummaryCard>
        <SummaryCard
          icon={Wrench}
          title="维修保养费用"
          value={formatCny(overview.expenses.serviceTotal)}
        >
          保养 {formatCny(overview.expenses.maintenance)}（
          {overview.recordCounts.maintenance} 次）
          <br />
          维修 {formatCny(overview.expenses.repair)}（
          {overview.recordCounts.repair} 次）
        </SummaryCard>
        <SummaryCard
          icon={CircleDollarSign}
          title="总支出"
          value={formatCny(overview.expenses.grandTotal)}
        >
          由能源费用和维修保养总费用组成
        </SummaryCard>
      </section>
      <p className="text-muted-foreground mt-3 text-sm">
        口径说明：这里的“总支出”只含加油、充电（含家充估算金额）和维修保养记录金额，
        按记录发生时间统计；不含零件采购、套餐、保险停车等其他费用。完整的现金口径和消耗口径请看
        <Link
          className="text-primary mx-1 hover:underline"
          href="/dashboard/costs"
        >
          费用中心
        </Link>
        。
      </p>

      {!hasVehicles ? (
        <section className="border-border bg-surface mt-8 rounded-xl border px-6 py-12 text-center shadow-sm">
          <span className="bg-primary-soft text-primary mx-auto flex size-11 items-center justify-center rounded-xl">
            <CarFront aria-hidden="true" className="size-5" />
          </span>
          <h2 className="text-foreground mt-4 font-semibold">暂无车辆</h2>
          <p className="text-muted-foreground mx-auto mt-2 max-w-lg text-sm leading-6">
            {role === "SUPER_ADMIN"
              ? "车辆创建后，费用与最近记录会显示在概览中。"
              : "暂无可查看的车辆，请联系家庭管理员分配车辆权限。"}
          </p>
          {role === "SUPER_ADMIN" ? (
            <Link
              className={cn(buttonVariants(), "mt-5")}
              href="/dashboard/vehicles"
            >
              前往车辆管理
            </Link>
          ) : null}
        </section>
      ) : (
        <>
          <VehicleSummaries overview={overview} />
          <RecentRecords overview={overview} />
        </>
      )}
    </div>
  );
}
