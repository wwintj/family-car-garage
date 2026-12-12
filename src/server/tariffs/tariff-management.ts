import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import { businessDateToDateColumn } from "@/lib/business-date";
import { getPrismaClient } from "@/server/db/prisma";
import {
  financeAudit,
  lockFinanceActor,
  type FinanceMutationContext,
} from "@/server/finance/finance-actor";
import { FinanceError } from "@/server/finance/finance-errors";
import type { RateInput } from "@/server/finance/finance-validation";

type Tx = Prisma.TransactionClient;

function rateData(rate: RateInput) {
  return rate.kind === "FIXED"
    ? {
        kind: "FIXED" as const,
        fixedPrice: new Prisma.Decimal(rate.fixedPrice!),
        bands: Prisma.DbNull,
      }
    : {
        kind: "TIME_OF_USE" as const,
        fixedPrice: null,
        bands: rate.bands.map((band) => ({
          name: band.name.trim(),
          start: band.start,
          end: band.end,
          price: band.price,
        })),
      };
}

async function lockTariff(tx: Tx, tariffId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>(
    Prisma.sql`SELECT id FROM \`Tariff\` WHERE id = ${tariffId} FOR UPDATE`,
  );
  if (rows.length === 0) throw new FinanceError("NOT_FOUND");
}

/** Super admin: a new household tariff with its first rate. */
export async function createTariff(
  actor: FinanceMutationContext,
  input: { name: string; notes: string | null; rate: RateInput },
) {
  return getPrismaClient().$transaction(async (tx) => {
    const { user } = await lockFinanceActor(tx, actor, {
      adminOnly: true,
      vehicleId: null,
      requireActiveVehicle: false,
    });
    const tariff = await tx.tariff.create({
      data: { name: input.name, notes: input.notes, createdByUserId: user.id },
      select: { id: true },
    });
    const rate = await tx.tariffRate.create({
      data: {
        tariffId: tariff.id,
        effectiveFrom: businessDateToDateColumn(input.rate.effectiveFrom),
        note: input.rate.note,
        createdByUserId: user.id,
        ...rateData(input.rate),
      },
      select: { id: true },
    });
    await financeAudit(
      tx,
      actor,
      AuditAction.ELECTRICITY_TARIFF_CHANGED,
      "Tariff",
      tariff.id,
      {
        change: "CREATED",
        rateId: rate.id,
        kind: input.rate.kind,
        effectiveFrom: input.rate.effectiveFrom,
      },
    );
    return { tariffId: tariff.id, rateId: rate.id };
  });
}

/** Super admin: prices from a date. Same date again = correction (latest wins). */
export async function addTariffRate(
  actor: FinanceMutationContext,
  tariffId: string,
  rate: RateInput,
) {
  return getPrismaClient().$transaction(async (tx) => {
    const { user } = await lockFinanceActor(tx, actor, {
      adminOnly: true,
      vehicleId: null,
      requireActiveVehicle: false,
    });
    await lockTariff(tx, tariffId);
    const created = await tx.tariffRate.create({
      data: {
        tariffId,
        effectiveFrom: businessDateToDateColumn(rate.effectiveFrom),
        note: rate.note,
        createdByUserId: user.id,
        ...rateData(rate),
      },
      select: { id: true },
    });
    await financeAudit(
      tx,
      actor,
      AuditAction.ELECTRICITY_TARIFF_CHANGED,
      "Tariff",
      tariffId,
      {
        change: "RATE_ADDED",
        rateId: created.id,
        kind: rate.kind,
        effectiveFrom: rate.effectiveFrom,
      },
    );
    return { rateId: created.id };
  });
}

/** Super admin: rename, notes, archive / restore. */
export async function updateTariff(
  actor: FinanceMutationContext,
  tariffId: string,
  input: { name: string; notes: string | null; isArchived: boolean },
) {
  return getPrismaClient().$transaction(async (tx) => {
    await lockFinanceActor(tx, actor, {
      adminOnly: true,
      vehicleId: null,
      requireActiveVehicle: false,
    });
    await lockTariff(tx, tariffId);
    const current = await tx.tariff.findUniqueOrThrow({
      where: { id: tariffId },
      select: { name: true, notes: true, isArchived: true },
    });
    const changed = (["name", "notes", "isArchived"] as const).filter(
      (field) => current[field] !== input[field],
    );
    if (changed.length === 0) throw new FinanceError("NO_CHANGES");
    await tx.tariff.update({ where: { id: tariffId }, data: input });
    await financeAudit(
      tx,
      actor,
      AuditAction.ELECTRICITY_TARIFF_CHANGED,
      "Tariff",
      tariffId,
      {
        change: "UPDATED",
        changedFields: changed,
      },
    );
    return { tariffId };
  });
}
