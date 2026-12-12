import {
  INTERVAL_PROBLEM_LABELS,
  type EfficiencyAverage,
  type EfficiencyInterval,
  type EfficiencyResult,
} from "@/lib/energy-efficiency";
import { formatEnergyDateTime } from "@/lib/energy-record-format";

function AverageText({
  average,
  unit,
}: {
  average: EfficiencyAverage;
  unit: string;
}) {
  if (!average) return <span className="text-muted-foreground">数据不足</span>;
  return (
    <span>
      <span className="text-foreground text-xl font-semibold">
        {average.per100}
      </span>{" "}
      {unit}/100km
      <span className="text-muted-foreground block text-xs">
        {average.km} km 内共 {average.amount} {unit}
        {average.estimated ? "，含估计的电量" : ""}
      </span>
    </span>
  );
}

function IntervalList({
  intervals,
  unit,
}: {
  intervals: EfficiencyInterval[];
  unit: string;
}) {
  if (intervals.length === 0) return null;
  return (
    <details className="mt-3">
      <summary className="text-muted-foreground cursor-pointer text-sm">
        区间明细（{intervals.length}）
      </summary>
      <ul className="mt-2 space-y-1 text-sm">
        {intervals
          .slice()
          .reverse()
          .slice(0, 50)
          .map((interval) => (
            <li
              className="border-border border-l-2 pl-3"
              key={`${interval.fromId}-${interval.toId}`}
            >
              <span className="text-muted-foreground">
                {formatEnergyDateTime(interval.fromAt)} →{" "}
                {formatEnergyDateTime(interval.toAt)}：
              </span>
              {interval.problem ? (
                <span className="text-muted-foreground">
                  不计入（{INTERVAL_PROBLEM_LABELS[interval.problem]}）
                </span>
              ) : (
                <span className="text-foreground tabular-nums">
                  {interval.km} km · {interval.amount} {unit} ·{" "}
                  {interval.per100} {unit}/100km
                  {interval.batteryPer100
                    ? ` · 电池侧 ${interval.batteryPer100}`
                    : ""}
                  {interval.estimated ? "（含估计）" : ""}
                </span>
              )}
            </li>
          ))}
      </ul>
    </details>
  );
}

/** Consumption computed on read; incomplete intervals are listed, not guessed. */
export function EnergyEfficiencySection({
  efficiency,
}: {
  efficiency: EfficiencyResult;
}) {
  const { fuel, electric } = efficiency;
  if (!fuel.applies && !electric.applies && !electric.notApplicableReason) {
    return null;
  }

  return (
    <section aria-labelledby="energy-efficiency" className="mt-8">
      <h2
        className="text-foreground text-lg font-semibold"
        id="energy-efficiency"
      >
        能耗
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">
        油耗只用两次“加满”之间的完整区间（满箱法）；电耗只用结束电量相同的两次充电之间的区间。
        缺里程、没标加满、换过里程表的区间不计入，也不估算。
      </p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {fuel.applies ? (
          <div className="border-border bg-surface rounded-xl border p-5 shadow-sm">
            <p className="text-muted-foreground text-sm">平均油耗</p>
            <p className="mt-1">
              <AverageText average={fuel.average} unit="L" />
            </p>
            <IntervalList intervals={fuel.intervals} unit="L" />
          </div>
        ) : null}
        <div className="border-border bg-surface rounded-xl border p-5 shadow-sm">
          <p className="text-muted-foreground text-sm">平均电耗（电网侧）</p>
          {electric.applies ? (
            <>
              <p className="mt-1">
                <AverageText average={electric.average} unit="kWh" />
              </p>
              {electric.batteryAverage ? (
                <p className="text-muted-foreground mt-2 text-sm">
                  电池侧 {electric.batteryAverage.per100} kWh/100km
                  （只用填了“电池得到的电量”的区间）
                </p>
              ) : null}
              <IntervalList intervals={electric.intervals} unit="kWh" />
            </>
          ) : (
            <p className="text-muted-foreground mt-1 text-sm">
              {electric.notApplicableReason ?? "不适用"}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
