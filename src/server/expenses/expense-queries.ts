import "server-only";

import { businessToday, dateColumnToBusinessDate } from "@/lib/business-date";
import type { ExpensePageDto, ExpenseVersionDto } from "@/lib/cost-types";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";

type Viewer = { id: string; role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER" };

const day = (value: Date | null) =>
  value === null ? null : dateColumnToBusinessDate(value);

/** Other costs of one vehicle; null when the viewer cannot see the vehicle. */
export async function getExpensePageForUser(
  viewer: Viewer,
  vehicleId: string,
): Promise<ExpensePageDto | null> {
  const prisma = getPrismaClient();
  const vehicle = await prisma.vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true, status: true },
  });
  if (!vehicle) return null;

  const [expenses, attachments] = await Promise.all([
    prisma.vehicleExpense.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          select: {
            versionNumber: true,
            category: true,
            title: true,
            amount: true,
            paidOn: true,
            occurredOn: true,
            coverageStart: true,
            coverageEnd: true,
            payee: true,
            notes: true,
            isVoided: true,
            correctionReason: true,
            createdAt: true,
            createdBy: { select: { displayName: true } },
            attachment: {
              select: { id: true, originalName: true, status: true },
            },
          },
        },
      },
    }),
    prisma.attachment.findMany({
      where: { vehicleId, status: "ACTIVE" },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { id: true, originalName: true },
    }),
  ]);

  const mapped = expenses.flatMap((expense) => {
    const history: ExpenseVersionDto[] = expense.versions.map((version) => ({
      versionNumber: version.versionNumber,
      category: version.category,
      title: version.title,
      amount: version.amount?.toFixed(2) ?? null,
      paidOn: day(version.paidOn),
      occurredOn: dateColumnToBusinessDate(version.occurredOn),
      coverageStart: day(version.coverageStart),
      coverageEnd: day(version.coverageEnd),
      payee: version.payee,
      attachment:
        version.attachment && version.attachment.status === "ACTIVE"
          ? { id: version.attachment.id, name: version.attachment.originalName }
          : null,
      notes: version.notes,
      isVoided: version.isVoided,
      correctionReason: version.correctionReason,
      createdByName: version.createdBy.displayName,
      createdAt: version.createdAt.toISOString(),
    }));
    const latest = history[0];
    return latest ? [{ id: expense.id, latest, history }] : [];
  });
  mapped.sort(
    (left, right) =>
      right.latest.occurredOn.localeCompare(left.latest.occurredOn) ||
      left.id.localeCompare(right.id),
  );

  return {
    vehicle,
    canCorrect: viewer.role === "SUPER_ADMIN",
    today: businessToday(),
    expenses: mapped,
    attachments: attachments.map((file) => ({
      id: file.id,
      name: file.originalName,
    })),
  };
}
