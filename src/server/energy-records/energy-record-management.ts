import "server-only";

import { AuditAction, Prisma } from "@/generated/prisma/client";
import type { EnergyRecordType } from "@/lib/energy-record-types";
import { isEnergyTypeCompatibleWithPowertrain } from "@/lib/energy-record-policy";
import { appendAuditLog } from "@/server/auth/audit";
import type { RequestContext } from "@/server/auth/request-context";
import { getPrismaClient } from "@/server/db/prisma";
import {
  lockEnergyRecordRow,
  lockLatestEnergyRecordVersionRow,
  lockSessionRow,
  lockUserRow,
  lockVehicleAccessRow,
  lockVehicleRow,
} from "@/server/db/row-locks";

import {
  estimateChargingCost,
  type ChargingEstimate,
} from "@/server/tariffs/tariff-estimation";

import { EnergyRecordError } from "./energy-record-errors";
import {
  calculateChangedEnergyFields,
  canCorrectEnergyRecord,
  canCreateEnergyRecord,
  type ComparableEnergySnapshot,
} from "./energy-record-policy";
import type {
  CorrectEnergyRecordInput,
  CreateEnergyRecordInput,
} from "./energy-record-validation";

export type EnergyActorSnapshot = {
  userId: string;
  sessionId: string;
  role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER";
};

type EnergyMutationContext = EnergyActorSnapshot & RequestContext;
type TransactionClient = Prisma.TransactionClient;

const actorSelect = {
  id: true,
  role: true,
  status: true,
  mustChangePassword: true,
} satisfies Prisma.UserSelect;

const vehicleSelect = {
  id: true,
  status: true,
  powertrain: true,
} satisfies Prisma.VehicleSelect;

const versionSnapshotSelect = {
  occurredAt: true,
  odometerKm: true,
  quantity: true,
  totalCost: true,
  stationName: true,
  locationName: true,
  notes: true,
  fuelGrade: true,
  isFullTank: true,
  chargingMode: true,
  startSoc: true,
  endSoc: true,
  durationMinutes: true,
  costKind: true,
  chargingSite: true,
  qtyEstimated: true,
  batteryKwh: true,
  tariffRateId: true,
} satisfies Prisma.EnergyRecordVersionSelect;

function toSnapshot(
  input: CreateEnergyRecordInput | CorrectEnergyRecordInput,
  occurredAt: Date,
  estimate: ChargingEstimate | null = null,
): ComparableEnergySnapshot {
  const charging = input.type === "CHARGING" ? input : null;
  return {
    occurredAt,
    odometerKm:
      input.odometerKm === null ? null : new Prisma.Decimal(input.odometerKm),
    quantity:
      input.quantity === null ? null : new Prisma.Decimal(input.quantity),
    totalCost: new Prisma.Decimal(estimate ? estimate.total : input.totalCost),
    stationName: input.stationName,
    locationName: input.locationName,
    notes: input.notes,
    fuelGrade: input.type === "FUEL" ? input.fuelGrade : null,
    isFullTank: input.type === "FUEL" ? input.isFullTank : null,
    chargingMode: input.type === "CHARGING" ? input.chargingMode : null,
    startSoc: input.type === "CHARGING" ? input.startSoc : null,
    endSoc: input.type === "CHARGING" ? input.endSoc : null,
    durationMinutes: input.type === "CHARGING" ? input.durationMinutes : null,
    costKind: charging?.costKind ?? "ACTUAL",
    chargingSite: charging?.chargingSite ?? null,
    qtyEstimated: charging?.qtyEstimated ?? false,
    batteryKwh:
      charging?.batteryKwh == null
        ? null
        : new Prisma.Decimal(charging.batteryKwh),
    tariffRateId: estimate?.tariffRateId ?? null,
  };
}

/** Prices a charge from the tariff when the request asks for it (M10). */
async function chargingEstimate(
  transaction: TransactionClient,
  input: CreateEnergyRecordInput | CorrectEnergyRecordInput,
  occurredAt: Date,
): Promise<ChargingEstimate | null> {
  if (input.type !== "CHARGING" || !input.estimate) return null;
  return estimateChargingCost(transaction, input.estimate, {
    occurredAt,
    durationMinutes: input.durationMinutes,
    quantity: input.quantity,
  });
}

function versionCreateData(
  input: CreateEnergyRecordInput | CorrectEnergyRecordInput,
  createdByUserId: string,
  correctionReason: string | null,
  occurredAt: Date,
) {
  return {
    ...toSnapshot(input, occurredAt),
    createdByUserId,
    correctionReason,
  };
}

/** Overrides from a tariff estimate: the server-computed total and its snapshot. */
function estimateData(estimate: ChargingEstimate | null) {
  return estimate
    ? {
        totalCost: new Prisma.Decimal(estimate.total),
        costKind: "ESTIMATED" as const,
        tariffRateId: estimate.tariffRateId,
        tariffBreakdown: estimate.lines,
      }
    : {};
}

async function lockAndReadBaseState(
  transaction: TransactionClient,
  actor: EnergyActorSnapshot,
  vehicleId: string,
) {
  await lockSessionRow(transaction, actor.sessionId);
  await lockUserRow(transaction, actor.userId);
  await lockVehicleRow(transaction, vehicleId);

  const [currentSession, currentActor, vehicle] = await Promise.all([
    transaction.session.findUnique({
      where: { id: actor.sessionId },
      select: {
        userId: true,
        revokedAt: true,
        expiresAt: true,
      },
    }),
    transaction.user.findUnique({
      where: { id: actor.userId },
      select: actorSelect,
    }),
    transaction.vehicle.findUnique({
      where: { id: vehicleId },
      select: vehicleSelect,
    }),
  ]);
  const now = new Date();

  if (
    !currentSession ||
    currentSession.userId !== actor.userId ||
    currentSession.revokedAt !== null ||
    currentSession.expiresAt <= now
  ) {
    throw new EnergyRecordError("UNAUTHENTICATED");
  }

  if (
    !currentActor ||
    currentActor.status !== "ACTIVE" ||
    currentActor.mustChangePassword
  ) {
    throw new EnergyRecordError("FORBIDDEN");
  }

  if (!vehicle) {
    throw new EnergyRecordError("VEHICLE_NOT_FOUND");
  }

  return { actor: currentActor, vehicle };
}

async function requireCreateAccess(
  transaction: TransactionClient,
  actor: Awaited<ReturnType<typeof lockAndReadBaseState>>["actor"],
  vehicle: Awaited<ReturnType<typeof lockAndReadBaseState>>["vehicle"],
  type: EnergyRecordType,
) {
  let hasVehicleAccess = actor.role === "SUPER_ADMIN";

  if (actor.role !== "SUPER_ADMIN") {
    await lockVehicleAccessRow(transaction, vehicle.id, actor.id);
    const access = await transaction.vehicleAccess.findUnique({
      where: {
        vehicleId_userId: {
          vehicleId: vehicle.id,
          userId: actor.id,
        },
      },
      select: { id: true },
    });

    if (!access) {
      throw new EnergyRecordError("VEHICLE_NOT_FOUND");
    }

    hasVehicleAccess = true;
  }

  if (vehicle.status !== "ACTIVE") {
    throw new EnergyRecordError("VEHICLE_ARCHIVED");
  }

  if (!isEnergyTypeCompatibleWithPowertrain(vehicle.powertrain, type)) {
    throw new EnergyRecordError("INCOMPATIBLE_TYPE");
  }

  if (!canCreateEnergyRecord(actor, vehicle, hasVehicleAccess, type)) {
    throw new EnergyRecordError("FORBIDDEN");
  }
}

function mapVersionConflict(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  ) {
    throw new EnergyRecordError("VERSION_CONFLICT");
  }

  throw error;
}

export async function createEnergyRecord(
  actor: EnergyMutationContext,
  vehicleId: string,
  input: CreateEnergyRecordInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    const current = await lockAndReadBaseState(transaction, actor, vehicleId);
    await requireCreateAccess(
      transaction,
      current.actor,
      current.vehicle,
      input.type,
    );
    const occurredAt = input.occurredAt ?? new Date();
    const est = await chargingEstimate(transaction, input, occurredAt);

    const record = await transaction.energyRecord.create({
      data: {
        vehicleId: current.vehicle.id,
        type: input.type,
        createdByUserId: current.actor.id,
      },
      select: { id: true },
    });

    await transaction.energyRecordVersion.create({
      data: {
        energyRecordId: record.id,
        versionNumber: 1,
        ...versionCreateData(input, current.actor.id, null, occurredAt),
        ...estimateData(est),
      },
    });
    await appendAuditLog(
      {
        actorUserId: current.actor.id,
        action: AuditAction.ENERGY_RECORD_CREATED,
        targetType: "EnergyRecord",
        targetId: record.id,
        metadata: {
          vehicleId: current.vehicle.id,
          recordType: input.type,
          versionNumber: 1,
          costKind:
            input.type === "CHARGING" && (est || input.costKind === "ESTIMATED")
              ? "ESTIMATED"
              : "ACTUAL",
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { ...record, estimatedCost: est?.total ?? null };
  });
}

export async function correctEnergyRecord(
  actor: EnergyMutationContext,
  vehicleId: string,
  recordId: string,
  input: CorrectEnergyRecordInput,
) {
  try {
    return await getPrismaClient().$transaction(async (transaction) => {
      const current = await lockAndReadBaseState(transaction, actor, vehicleId);

      if (!canCorrectEnergyRecord(current.actor, current.vehicle)) {
        throw new EnergyRecordError("FORBIDDEN");
      }

      await lockEnergyRecordRow(transaction, recordId);
      const record = await transaction.energyRecord.findFirst({
        where: {
          id: recordId,
          vehicleId: current.vehicle.id,
        },
        select: {
          id: true,
          type: true,
        },
      });

      if (!record) {
        throw new EnergyRecordError("RECORD_NOT_FOUND");
      }

      if (record.type !== input.type) {
        throw new EnergyRecordError("TYPE_MISMATCH");
      }

      await lockLatestEnergyRecordVersionRow(transaction, record.id);
      const latestVersion = await transaction.energyRecordVersion.findFirst({
        where: { energyRecordId: record.id },
        select: {
          versionNumber: true,
          ...versionSnapshotSelect,
        },
        orderBy: { versionNumber: "desc" },
      });

      if (!latestVersion) {
        throw new EnergyRecordError("RECORD_NOT_FOUND");
      }

      const estimate = await chargingEstimate(
        transaction,
        input,
        input.occurredAt,
      );
      const nextSnapshot = toSnapshot(input, input.occurredAt, estimate);
      const changedFields = calculateChangedEnergyFields(
        latestVersion,
        nextSnapshot,
      );

      if (changedFields.length === 0) {
        throw new EnergyRecordError("NO_CHANGES");
      }

      const versionNumber = latestVersion.versionNumber + 1;

      await transaction.energyRecordVersion.create({
        data: {
          energyRecordId: record.id,
          versionNumber,
          ...versionCreateData(
            input,
            current.actor.id,
            input.correctionReason,
            input.occurredAt,
          ),
          ...estimateData(estimate),
        },
      });
      await appendAuditLog(
        {
          actorUserId: current.actor.id,
          action: AuditAction.ENERGY_RECORD_CORRECTED,
          targetType: "EnergyRecord",
          targetId: record.id,
          metadata: {
            vehicleId: current.vehicle.id,
            recordType: record.type,
            versionNumber,
            changedFields,
          },
          ipAddress: actor.ipAddress,
        },
        transaction,
      );

      return { versionNumber };
    });
  } catch (error) {
    mapVersionConflict(error);
  }
}
