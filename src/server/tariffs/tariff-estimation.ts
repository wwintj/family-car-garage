import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { businessDateOf, dateColumnToBusinessDate } from "@/lib/business-date";
import {
  estimateByBands,
  estimateByWindow,
  estimateFixed,
  pickRate,
  readBands,
  validateBands,
  type EstimateLine,
} from "@/lib/tariff-estimate";
import { EnergyRecordError } from "@/server/energy-records/energy-record-errors";

export type ChargingEstimateRequest = {
  tariffId: string;
  mode: "WINDOW" | "BANDS";
  bandKwh: { name: string; kwh: string }[];
};

export type ChargingEstimate = {
  tariffRateId: string;
  total: string;
  lines: EstimateLine[];
};

/**
 * Prices a charge from the household tariff in force on its business date.
 * Runs inside the record's transaction; the result is stored as a snapshot
 * so later tariff changes never rewrite history.
 */
export async function estimateChargingCost(
  tx: Prisma.TransactionClient,
  request: ChargingEstimateRequest,
  charge: {
    occurredAt: Date;
    durationMinutes: number | null;
    quantity: string;
  },
): Promise<ChargingEstimate> {
  const tariff = await tx.tariff.findUnique({
    where: { id: request.tariffId },
    select: {
      isArchived: true,
      rates: {
        select: {
          id: true,
          effectiveFrom: true,
          createdAt: true,
          kind: true,
          fixedPrice: true,
          bands: true,
        },
      },
    },
  });
  if (!tariff || tariff.isArchived) {
    throw new EnergyRecordError("ESTIMATE_INVALID", "电价方案不存在或已停用");
  }
  const date = businessDateOf(charge.occurredAt);
  const rate = pickRate(
    tariff.rates.map((row) => ({
      ...row,
      effectiveFrom: dateColumnToBusinessDate(row.effectiveFrom),
      createdAt: row.createdAt.toISOString(),
    })),
    date,
  );
  if (!rate) {
    throw new EnergyRecordError(
      "ESTIMATE_INVALID",
      `${date} 还没有生效的电价，请先在电价方案里添加`,
    );
  }

  if (rate.kind === "FIXED") {
    const estimate = estimateFixed(
      rate.fixedPrice!.toString(),
      charge.quantity,
    );
    return { tariffRateId: rate.id, ...estimate };
  }

  const bands = readBands(rate.bands);
  if (validateBands(bands).length > 0) {
    throw new EnergyRecordError("ESTIMATE_INVALID", "电价时段设置有误");
  }
  if (request.mode === "WINDOW") {
    if (!charge.durationMinutes) {
      throw new EnergyRecordError(
        "ESTIMATE_INVALID",
        "按时间估算需要填写充电时长",
      );
    }
    const estimate = estimateByWindow(
      bands,
      charge.occurredAt,
      charge.durationMinutes,
      charge.quantity,
    );
    return { tariffRateId: rate.id, ...estimate };
  }
  const result = estimateByBands(bands, request.bandKwh, charge.quantity);
  if (!result.ok) throw new EnergyRecordError("ESTIMATE_INVALID", result.issue);
  return { tariffRateId: rate.id, ...result.estimate };
}
