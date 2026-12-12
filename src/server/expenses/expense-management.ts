import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import {
  businessDateToDateColumn,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import { getPrismaClient } from "@/server/db/prisma";
import {
  financeAudit,
  lockFinanceActor,
  type FinanceMutationContext,
} from "@/server/finance/finance-actor";
import { FinanceError } from "@/server/finance/finance-errors";
import type { ExpenseFields } from "@/server/finance/finance-validation";

type Tx = Prisma.TransactionClient;

const date = (value: string | null) =>
  value === null ? null : businessDateToDateColumn(value);

function versionData(fields: ExpenseFields) {
  return {
    category: fields.category,
    title: fields.title,
    amount: fields.amount === null ? null : new Prisma.Decimal(fields.amount),
    paidOn: date(fields.paidOn),
    occurredOn: businessDateToDateColumn(fields.occurredOn),
    coverageStart: date(fields.coverageStart),
    coverageEnd: date(fields.coverageEnd),
    payee: fields.payee,
    attachmentId: fields.attachmentId,
    notes: fields.notes,
  };
}

async function assertAttachment(
  tx: Tx,
  vehicleId: string,
  attachmentId: string | null,
) {
  if (attachmentId === null) return;
  const file = await tx.attachment.findUnique({
    where: { id: attachmentId },
    select: { vehicleId: true, status: true },
  });
  if (!file || file.vehicleId !== vehicleId || file.status !== "ACTIVE") {
    throw new FinanceError("ATTACHMENT_NOT_USABLE");
  }
}

/** Anyone with access to the vehicle may record an expense. */
export async function createVehicleExpense(
  actor: FinanceMutationContext,
  vehicleId: string,
  fields: ExpenseFields,
) {
  return getPrismaClient().$transaction(async (tx) => {
    const { user } = await lockFinanceActor(tx, actor, {
      adminOnly: false,
      vehicleId,
      requireActiveVehicle: true,
    });
    await assertAttachment(tx, vehicleId, fields.attachmentId);
    const expense = await tx.vehicleExpense.create({
      data: {
        vehicleId,
        createdByUserId: user.id,
        versions: {
          create: {
            versionNumber: 1,
            createdByUserId: user.id,
            ...versionData(fields),
          },
        },
      },
      select: { id: true },
    });
    await financeAudit(
      tx,
      actor,
      AuditAction.VEHICLE_EXPENSE_CREATED,
      "VehicleExpense",
      expense.id,
      {
        vehicleId,
        category: fields.category,
        versionNumber: 1,
        amountKnown: fields.amount !== null,
      },
    );
    return { expenseId: expense.id };
  });
}

const COMPARED = [
  "category",
  "title",
  "amount",
  "paidOn",
  "occurredOn",
  "coverageStart",
  "coverageEnd",
  "payee",
  "attachmentId",
  "notes",
] as const;

/** Super admin: a corrected snapshot, or a void, as a new version with a reason. */
export async function changeVehicleExpense(
  actor: FinanceMutationContext,
  vehicleId: string,
  expenseId: string,
  change:
    { fields: ExpenseFields; reason: string } | { void: true; reason: string },
) {
  try {
    return await getPrismaClient().$transaction(async (tx) => {
      await lockFinanceActor(tx, actor, {
        adminOnly: true,
        vehicleId,
        requireActiveVehicle: false,
      });
      const rows = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM \`VehicleExpense\` WHERE id = ${expenseId} AND vehicleId = ${vehicleId} FOR UPDATE`,
      );
      if (rows.length === 0) throw new FinanceError("NOT_FOUND");
      const latest = await tx.vehicleExpenseVersion.findFirstOrThrow({
        where: { expenseId },
        orderBy: { versionNumber: "desc" },
      });
      if (latest.isVoided) throw new FinanceError("ALREADY_VOIDED");

      const current: ExpenseFields = {
        category: latest.category,
        title: latest.title,
        amount: latest.amount?.toFixed(2) ?? null,
        paidOn: latest.paidOn ? dateColumnToBusinessDate(latest.paidOn) : null,
        occurredOn: dateColumnToBusinessDate(latest.occurredOn),
        coverageStart: latest.coverageStart
          ? dateColumnToBusinessDate(latest.coverageStart)
          : null,
        coverageEnd: latest.coverageEnd
          ? dateColumnToBusinessDate(latest.coverageEnd)
          : null,
        payee: latest.payee,
        attachmentId: latest.attachmentId,
        notes: latest.notes,
      };
      const isVoid = "void" in change;
      const next = isVoid ? current : change.fields;
      const changedFields = isVoid
        ? ["isVoided"]
        : COMPARED.filter((field) => current[field] !== next[field]);
      if (changedFields.length === 0) throw new FinanceError("NO_CHANGES");
      if (!isVoid) await assertAttachment(tx, vehicleId, next.attachmentId);

      const versionNumber = latest.versionNumber + 1;
      await tx.vehicleExpenseVersion.create({
        data: {
          expenseId,
          versionNumber,
          isVoided: isVoid,
          correctionReason: change.reason,
          createdByUserId: actor.userId,
          ...versionData(next),
        },
      });
      await financeAudit(
        tx,
        actor,
        AuditAction.VEHICLE_EXPENSE_CORRECTED,
        "VehicleExpense",
        expenseId,
        {
          vehicleId,
          versionNumber,
          voided: isVoid,
          changedFields,
        },
      );
      return { versionNumber };
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new FinanceError("NO_CHANGES", "记录已被更正，请刷新后重试");
    }
    throw error;
  }
}
