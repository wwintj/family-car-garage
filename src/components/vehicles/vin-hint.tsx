"use client";

import {
  VIN_LENGTH,
  VIN_REGION_LABELS,
  analyzeVin,
  describeVinAnalysis,
} from "@/lib/vin";
import { cn } from "@/lib/utils";

/** Live, offline VIN structure hint for the vehicle form. */
export function VinHint({
  id,
  vin,
  modelYear,
}: {
  id: string;
  vin: string;
  modelYear: number | null;
}) {
  if (!vin) {
    return null;
  }

  if (vin.length < VIN_LENGTH) {
    return (
      <p className="text-muted-foreground text-xs" id={id}>
        已输入 {vin.length}/{VIN_LENGTH} 位
      </p>
    );
  }

  const analysis = analyzeVin(vin, { modelYear });
  const warning =
    !analysis.valid ||
    analysis.checkDigit.status === "MISMATCH" ||
    analysis.modelYearConflict;

  return (
    <div
      aria-live="polite"
      className={cn(
        "space-y-0.5 text-xs",
        warning ? "text-danger" : "text-muted-foreground",
      )}
      id={id}
    >
      {analysis.valid && analysis.region ? (
        <p>地区大区：{VIN_REGION_LABELS[analysis.region]}</p>
      ) : null}
      {describeVinAnalysis(analysis).map((note) => (
        <p key={note}>{note}</p>
      ))}
      <p className="text-muted-foreground">
        仅检查 VIN 结构，不代表品牌或车型信息。
      </p>
    </div>
  );
}
