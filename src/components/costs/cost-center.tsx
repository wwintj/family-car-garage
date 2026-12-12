import { Download, Zap } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { buttonVariants } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import {
  COST_BASIS_LABELS,
  COST_CATEGORY_LABELS,
  COST_SOURCE_LABELS,
  formatYuan,
  type CostBasis,
} from "@/lib/cost-report";
import type { CostPageDto } from "@/lib/cost-types";
import { cn } from "@/lib/utils";

const BASIS_HINTS: Record<CostBasis, string> = {
  CASH: "按付款日计入：买零件、买套餐、交保险当天就算花了。看“这段时间花出去多少钱”。",
  CONSUMPTION:
    "按用掉的时候计入：零件在领用到车上时计入，保险和套餐按覆盖期每天平摊。看“这辆车这段时间用掉多少钱”。",
};

function query(
  data: CostPageDto,
  change: Partial<
    Record<"basis" | "year" | "month" | "vehicleId", string | null>
  >,
): string {
  const params = new URLSearchParams();
  const next = {
    basis: data.basis,
    year: data.year,
    month: data.month,
    vehicleId: data.vehicleId,
    ...change,
  };
  for (const [key, value] of Object.entries(next)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

function Amount({
  value,
  estimated,
  unknownCount = 0,
}: {
  value: string;
  estimated?: string;
  unknownCount?: number;
}) {
  // Only unknown amounts: say so instead of showing a misleading ¥0.00.
  if (
    value === "0.00" &&
    (!estimated || estimated === "0.00") &&
    unknownCount > 0
  ) {
    return <span className="text-muted-foreground">金额未知</span>;
  }
  return (
    <span>
      {formatYuan(value)}
      {estimated && estimated !== "0.00" ? (
        <span className="text-muted-foreground text-xs">
          {" "}
          + 估算 {formatYuan(estimated)}
        </span>
      ) : null}
    </span>
  );
}

function kmText(km: string | null): string {
  if (km === null) return "里程不足";
  const [whole = "0", fraction] = km.split(".");
  return `${Number(whole).toLocaleString("zh-CN")}${fraction && fraction !== "0" ? `.${fraction}` : ""} km`;
}

export function CostCenter({ data }: { data: CostPageDto }) {
  const { report } = data;
  const max = report.trend.reduce((top, point) => {
    const value = Number(point.actual) + Number(point.estimated);
    return value > top ? value : top;
  }, 0);
  const vehicleName = new Map(data.vehicles.map((v) => [v.id, v.name]));
  const otherBasis: CostBasis = data.basis === "CASH" ? "CONSUMPTION" : "CASH";

  return (
    <div className="mx-auto w-full max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            费用中心
          </h1>
          <p className="text-muted-foreground mt-2 max-w-3xl">
            {data.periodLabel}
            {data.vehicleId
              ? ` · ${vehicleName.get(data.vehicleId) ?? ""}`
              : " · 全部可见车辆"}
            。只计每条记录的最新版本；作废的不计；金额未知的单列，不当作 0。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className={buttonVariants({ variant: "outline" })}
            href="/dashboard/costs/tariffs"
          >
            <Zap aria-hidden="true" className="size-4" />
            电价方案
          </Link>
          <a
            className={buttonVariants({ variant: "outline" })}
            href={`/api/costs/export?${query(data, {})}`}
          >
            <Download aria-hidden="true" className="size-4" />
            导出 CSV
          </a>
        </div>
      </header>

      <nav aria-label="费用口径" className="mt-6 flex flex-wrap gap-2">
        {(Object.keys(COST_BASIS_LABELS) as CostBasis[]).map((basis) => (
          <Link
            aria-current={basis === data.basis ? "page" : undefined}
            className={cn(
              "rounded-full border px-4 py-1.5 text-sm font-medium",
              basis === data.basis
                ? "border-primary bg-primary-soft text-primary"
                : "border-border text-muted-foreground hover:text-foreground",
            )}
            href={`/dashboard/costs?${query(data, { basis })}`}
            key={basis}
          >
            {COST_BASIS_LABELS[basis]}
          </Link>
        ))}
      </nav>
      <p className="text-muted-foreground mt-2 text-sm">
        {BASIS_HINTS[data.basis]}
      </p>

      <form
        action="/dashboard/costs"
        className="border-border bg-surface mt-4 grid gap-3 rounded-xl border p-4 sm:grid-cols-4"
        method="get"
      >
        <input name="basis" type="hidden" value={data.basis} />
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">年份</span>
          <Select defaultValue={data.year} name="year">
            {data.years.map((year) => (
              <option key={year} value={year}>
                {year} 年
              </option>
            ))}
            <option value="all">全部时间</option>
          </Select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">月份</span>
          <Select defaultValue={data.month ?? ""} name="month">
            <option value="">全年</option>
            {Array.from({ length: 12 }, (_, index) => (
              <option key={index} value={String(index + 1)}>
                {index + 1} 月
              </option>
            ))}
          </Select>
        </label>
        <label className="text-sm">
          <span className="text-muted-foreground mb-1 block">车辆</span>
          <Select defaultValue={data.vehicleId ?? ""} name="vehicleId">
            <option value="">全部可见车辆</option>
            {data.vehicles.map((vehicle) => (
              <option key={vehicle.id} value={vehicle.id}>
                {vehicle.name}
                {vehicle.status === "ARCHIVED" ? "（已归档）" : ""}
              </option>
            ))}
          </Select>
        </label>
        <div className="flex items-end">
          <button className={cn(buttonVariants(), "w-full")} type="submit">
            查看
          </button>
        </div>
      </form>

      {data.truncated ? (
        <p className="text-danger mt-4 text-sm" role="alert">
          记录太多，只统计了每类前 20,000 条，合计可能偏小。
        </p>
      ) : null}

      <section aria-label="合计" className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="border-border bg-surface rounded-xl border p-5">
          <p className="text-muted-foreground text-sm">实际金额</p>
          <p className="text-foreground mt-1 text-2xl font-semibold">
            {formatYuan(report.totals.actual)}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            {COST_BASIS_LABELS[otherBasis]}同期：
            {formatYuan(data.otherBasisTotal)}
          </p>
        </div>
        <div className="border-border bg-surface rounded-xl border p-5">
          <p className="text-muted-foreground text-sm">估算金额（另计）</p>
          <p className="text-foreground mt-1 text-2xl font-semibold">
            {formatYuan(report.totals.estimated)}
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            家充按电价方案估算，不计入实际金额。
          </p>
        </div>
        <div className="border-border bg-surface rounded-xl border p-5">
          <p className="text-muted-foreground text-sm">金额未知</p>
          <p className="text-foreground mt-1 text-2xl font-semibold">
            {report.totals.unknownCount} 条
          </p>
          <p className="text-muted-foreground mt-1 text-xs">
            没填价格的套餐、费用或成本未知的库存，不当作 0。
          </p>
        </div>
      </section>

      <section aria-labelledby="trend-heading" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="trend-heading"
        >
          {data.trendGranularity === "month" ? "按月" : "按年"}趋势
        </h2>
        {report.trend.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            这段时间没有费用。
          </p>
        ) : (
          <ul className="mt-3 space-y-1.5">
            {report.trend.map((point) => {
              const actual = Number(point.actual);
              const estimated = Number(point.estimated);
              const width = (value: number) =>
                max > 0 ? `${Math.max(0, (value / max) * 100)}%` : "0%";
              return (
                <li
                  className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm"
                  key={point.key}
                >
                  <span className="text-muted-foreground tabular-nums">
                    {point.key}
                  </span>
                  <span
                    className="bg-surface-soft flex h-3 overflow-hidden rounded-full"
                    aria-hidden="true"
                  >
                    <span
                      className="bg-primary h-full"
                      style={{ width: width(actual) }}
                    />
                    <span
                      className="bg-primary/40 h-full"
                      style={{ width: width(estimated) }}
                    />
                  </span>
                  <span className="text-foreground text-right tabular-nums">
                    <Amount estimated={point.estimated} value={point.actual} />
                    {point.unknownCount > 0 ? (
                      <span className="text-muted-foreground text-xs">
                        {" "}
                        · 未知 {point.unknownCount}
                      </span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-labelledby="category-heading">
          <h2
            className="text-foreground text-lg font-semibold"
            id="category-heading"
          >
            按类别
          </h2>
          {report.byCategory.length === 0 ? (
            <p className="text-muted-foreground mt-3 text-sm">暂无。</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <tbody>
                {report.byCategory.map((row) => (
                  <tr className="border-border border-b" key={row.category}>
                    <td className="py-2">
                      {COST_CATEGORY_LABELS[row.category]}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      <Amount
                        estimated={row.estimated}
                        unknownCount={row.unknownCount}
                        value={row.actual}
                      />
                      {row.unknownCount > 0 ? (
                        <span className="text-muted-foreground text-xs">
                          {" "}
                          · 未知 {row.unknownCount}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="compare-heading">
          <h2
            className="text-foreground text-lg font-semibold"
            id="compare-heading"
          >
            车辆对比（同一时间段）
          </h2>
          <p className="text-muted-foreground mt-1 text-xs">
            每公里成本 = 消耗口径实际金额 ÷
            统一里程时间线里这段时间的行驶里程；不含家庭公共的采购和库存损耗。
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <thead className="text-muted-foreground text-left text-xs">
                <tr>
                  <th className="py-2 font-medium">车辆</th>
                  <th className="py-2 text-right font-medium">现金</th>
                  <th className="py-2 text-right font-medium">消耗</th>
                  <th className="py-2 text-right font-medium">里程</th>
                  <th className="py-2 text-right font-medium">元/km</th>
                  <th className="py-2 text-right font-medium">平均能耗</th>
                </tr>
              </thead>
              <tbody>
                {data.comparison.map((row) => (
                  <tr
                    className="border-border border-b align-top"
                    key={row.vehicleId}
                  >
                    <td className="py-2">
                      <Link
                        className="hover:underline"
                        href={`/dashboard/costs?${query(data, { vehicleId: row.vehicleId })}`}
                      >
                        {row.name}
                      </Link>
                      {row.status === "ARCHIVED" ? (
                        <span className="ml-1">
                          <Badge>已归档</Badge>
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {formatYuan(row.cash)}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      <Amount
                        estimated={row.estimated}
                        value={row.consumption}
                      />
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {kmText(row.km)}
                      {row.kmConflict ? (
                        <span className="text-danger block text-xs">
                          含冲突读数，已跳过
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right tabular-nums">
                      {row.perKm ?? "—"}
                      {row.perKmWithEstimate &&
                      row.perKmWithEstimate !== row.perKm ? (
                        <span className="text-muted-foreground block text-xs">
                          含估算 {row.perKmWithEstimate}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 text-right text-xs">
                      {row.fuel ? (
                        <span className="block">{row.fuel.per100} L/100km</span>
                      ) : null}
                      {row.electric ? (
                        <span className="block">
                          {row.electric.per100} kWh/100km
                          {row.electric.estimated ? "（含估算）" : ""}
                        </span>
                      ) : null}
                      {!row.fuel && !row.electric ? (
                        <span className="text-muted-foreground">数据不足</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section aria-labelledby="rows-heading" className="mt-8">
        <h2 className="text-foreground text-lg font-semibold" id="rows-heading">
          明细（{report.rows.length}）
        </h2>
        {report.rows.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            这段时间没有费用。
          </p>
        ) : (
          <ul className="divide-border border-border bg-surface mt-3 divide-y rounded-xl border">
            {report.rows.slice(0, 300).map((row) => (
              <li
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm"
                key={`${row.entryId}:${row.date}`}
              >
                <div className="min-w-0">
                  <p className="text-foreground">
                    {row.href ? (
                      <Link className="hover:underline" href={row.href}>
                        {row.title}
                      </Link>
                    ) : (
                      row.title
                    )}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {row.date}
                    {row.endDate !== row.date
                      ? ` 至 ${row.endDate}`
                      : ""} · {COST_CATEGORY_LABELS[row.category]} ·{" "}
                    {COST_SOURCE_LABELS[row.source]} ·{" "}
                    {row.vehicleId
                      ? (vehicleName.get(row.vehicleId) ?? "")
                      : "家庭公共"}
                  </p>
                </div>
                <p className="text-foreground tabular-nums">
                  {formatYuan(row.amount)}
                  {row.estimated ? (
                    <span className="ml-1">
                      <Badge tone="primary">估算</Badge>
                    </span>
                  ) : null}
                  {row.fullAmount ? (
                    <span className="text-muted-foreground block text-right text-xs">
                      总额 {formatYuan(row.fullAmount)}
                    </span>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
        {report.rows.length > 300 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            只显示前 300 条，完整明细请导出 CSV。
          </p>
        ) : null}
      </section>
    </div>
  );
}
