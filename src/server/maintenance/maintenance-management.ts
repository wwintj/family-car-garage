import "server-only";

import { AuditAction, type Prisma } from "@/generated/prisma/client";
import {
  businessDateToDateColumn,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import type { MaintenanceEventKindName } from "@/lib/maintenance-types";
import { appendAuditLog } from "@/server/auth/audit";
import { getPrismaClient } from "@/server/db/prisma";

import {
  lockMaintenanceActor,
  type MaintenanceMutationContext,
} from "./maintenance-actor";
import { MaintenanceError } from "./maintenance-errors";
import { previewImport } from "./maintenance-import";
import type {
  CorrectEventInput,
  CreateCbsReadingInput,
  CreateEventInput,
  RuleFields,
} from "./maintenance-validation";

type Tx = Prisma.TransactionClient;

const RULE_FIELD_NAMES = [
  "itemName",
  "action",
  "kind",
  "category",
  "firstIntervalKm",
  "firstIntervalMonths",
  "intervalKm",
  "intervalMonths",
  "condition",
  "notes",
  "reminderDays",
  "reminderKm",
] as const satisfies readonly (keyof RuleFields)[];

async function latestRuleVersion(transaction: Tx, ruleId: string) {
  return transaction.maintenanceRuleVersion.findFirst({
    where: { ruleId },
    orderBy: { versionNumber: "desc" },
  });
}

/** The rule's vehicle, read before locking so the lock order is kept. */
async function ruleVehicleId(ruleId: string): Promise<string> {
  const rule = await getPrismaClient().maintenanceRule.findUnique({
    where: { id: ruleId },
    select: { vehicleId: true },
  });

  if (!rule) throw new MaintenanceError("NOT_FOUND");
  return rule.vehicleId;
}

export async function createMaintenanceRule(
  actor: MaintenanceMutationContext,
  vehicleId: string,
  input: { fields: RuleFields; ruleDraftId: string | null },
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });

    if (input.ruleDraftId) {
      const draft = await transaction.ruleDraft.findUnique({
        where: { id: input.ruleDraftId },
        select: {
          vehicleId: true,
          status: true,
          maintenanceRule: { select: { id: true } },
        },
      });

      // Only a reviewed and confirmed draft may become a rule: the system
      // never sets a manufacturer interval from an unreviewed source.
      if (
        !draft ||
        draft.vehicleId !== vehicleId ||
        draft.status !== "CONFIRMED"
      ) {
        throw new MaintenanceError("DRAFT_NOT_USABLE");
      }

      if (draft.maintenanceRule) {
        throw new MaintenanceError("DRAFT_ALREADY_USED");
      }
    }

    const rule = await transaction.maintenanceRule.create({
      data: {
        vehicleId,
        ruleDraftId: input.ruleDraftId,
        createdByUserId: actor.userId,
        versions: {
          create: {
            versionNumber: 1,
            ...input.fields,
            isActive: true,
            createdByUserId: actor.userId,
          },
        },
      },
      select: { id: true },
    });

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.MAINTENANCE_RULE_CHANGED,
        targetType: "MaintenanceRule",
        targetId: rule.id,
        metadata: {
          vehicleId,
          versionNumber: 1,
          kind: input.fields.kind,
          category: input.fields.category,
          fromRuleDraft: input.ruleDraftId !== null,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { ruleId: rule.id, versionNumber: 1 };
  });
}

export async function updateMaintenanceRule(
  actor: MaintenanceMutationContext,
  ruleId: string,
  input: { fields: RuleFields; isActive: boolean; changeReason: string },
) {
  const vehicleId = await ruleVehicleId(ruleId);

  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });

    const latest = await latestRuleVersion(transaction, ruleId);
    if (!latest) throw new MaintenanceError("NOT_FOUND");

    const changedFields: string[] = RULE_FIELD_NAMES.filter(
      (name) => latest[name] !== input.fields[name],
    );
    if (latest.isActive !== input.isActive) changedFields.push("isActive");
    if (changedFields.length === 0) throw new MaintenanceError("NO_CHANGES");

    const versionNumber = latest.versionNumber + 1;
    await transaction.maintenanceRuleVersion.create({
      data: {
        ruleId,
        versionNumber,
        ...input.fields,
        isActive: input.isActive,
        changeReason: input.changeReason,
        createdByUserId: actor.userId,
      },
    });

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.MAINTENANCE_RULE_CHANGED,
        targetType: "MaintenanceRule",
        targetId: ruleId,
        metadata: { vehicleId, versionNumber, changedFields },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { ruleId, versionNumber };
  });
}

/** Which kinds of completed work may be recorded against a rule. */
function eventKindAllowed(
  rule: { action: string; kind: string },
  kind: MaintenanceEventKindName,
): boolean {
  if (kind === "BASELINE") return rule.kind !== "CONDITION";
  if (kind === "REPLACE") return true;
  return kind === rule.action;
}

async function assertServiceRecord(
  transaction: Tx,
  vehicleId: string,
  serviceRecordId: string | null,
) {
  if (serviceRecordId === null) return;

  const record = await transaction.serviceRecord.findUnique({
    where: { id: serviceRecordId },
    select: { vehicleId: true },
  });

  if (!record || record.vehicleId !== vehicleId) {
    throw new MaintenanceError("SERVICE_RECORD_NOT_USABLE");
  }
}

async function activeRuleOfVehicle(
  transaction: Tx,
  vehicleId: string,
  ruleId: string,
) {
  const rule = await transaction.maintenanceRule.findUnique({
    where: { id: ruleId },
    select: { vehicleId: true },
  });

  if (!rule || rule.vehicleId !== vehicleId)
    throw new MaintenanceError("NOT_FOUND");

  const latest = await latestRuleVersion(transaction, ruleId);
  if (!latest) throw new MaintenanceError("NOT_FOUND");
  if (!latest.isActive) throw new MaintenanceError("RULE_INACTIVE");

  return latest;
}

function eventVersionData(input: {
  kind: MaintenanceEventKindName;
  performedOn: string | null;
  datePrecision: CreateEventInput["datePrecision"];
  odometerKm: string | null;
  notes: string | null;
}) {
  return {
    kind: input.kind,
    performedOn:
      input.performedOn === null
        ? null
        : businessDateToDateColumn(input.performedOn),
    datePrecision: input.datePrecision,
    odometerKm: input.odometerKm,
    notes: input.notes,
  };
}

/**
 * Records a completed maintenance event inside the caller's transaction,
 * after the actor and vehicle are locked and checked. Used by work orders.
 */
export async function createEventLocked(
  transaction: Tx,
  actor: MaintenanceMutationContext,
  vehicleId: string,
  input: CreateEventInput,
): Promise<{ eventId: string }> {
  const rule = await activeRuleOfVehicle(transaction, vehicleId, input.ruleId);
  if (!eventKindAllowed(rule, input.kind))
    throw new MaintenanceError("RULE_KIND_MISMATCH");
  await assertServiceRecord(transaction, vehicleId, input.serviceRecordId);

  const event = await transaction.maintenanceEvent.create({
    data: {
      vehicleId,
      ruleId: input.ruleId,
      serviceRecordId: input.serviceRecordId,
      createdByUserId: actor.userId,
      versions: {
        create: {
          versionNumber: 1,
          ...eventVersionData(input),
          createdByUserId: actor.userId,
        },
      },
    },
    select: { id: true },
  });

  await appendAuditLog(
    {
      actorUserId: actor.userId,
      action: AuditAction.MAINTENANCE_EVENT_CREATED,
      targetType: "MaintenanceEvent",
      targetId: event.id,
      metadata: {
        vehicleId,
        ruleId: input.ruleId,
        kind: input.kind,
        datePrecision: input.datePrecision,
        linkedServiceRecord: input.serviceRecordId !== null,
      },
      ipAddress: actor.ipAddress,
    },
    transaction,
  );

  return { eventId: event.id };
}

/** Members with access record completed work and back-fill history. */
export async function createMaintenanceEvent(
  actor: MaintenanceMutationContext,
  vehicleId: string,
  input: CreateEventInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });

    return createEventLocked(transaction, actor, vehicleId, input);
  });
}

/** Correcting or voiding a formal record is for the super admin only. */
export async function correctMaintenanceEvent(
  actor: MaintenanceMutationContext,
  eventId: string,
  input: CorrectEventInput,
) {
  const identity = await getPrismaClient().maintenanceEvent.findUnique({
    where: { id: eventId },
    select: { vehicleId: true },
  });
  if (!identity) throw new MaintenanceError("NOT_FOUND");

  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, identity.vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });

    const event = await transaction.maintenanceEvent.findUnique({
      where: { id: eventId },
      select: {
        ruleId: true,
        versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      },
    });
    const latest = event?.versions[0];
    if (!event || !latest) throw new MaintenanceError("NOT_FOUND");

    const rule = await latestRuleVersion(transaction, event.ruleId);
    if (!rule) throw new MaintenanceError("NOT_FOUND");
    if (!input.isVoided && !eventKindAllowed(rule, input.kind)) {
      throw new MaintenanceError("RULE_KIND_MISMATCH");
    }

    const next = eventVersionData(input);
    const before = {
      kind: latest.kind,
      performedOn:
        latest.performedOn === null
          ? null
          : dateColumnToBusinessDate(latest.performedOn),
      datePrecision: latest.datePrecision,
      odometerKm:
        latest.odometerKm === null ? null : latest.odometerKm.toString(),
      notes: latest.notes,
      isVoided: latest.isVoided,
    };
    const after = {
      kind: input.kind,
      performedOn: input.performedOn,
      datePrecision: input.datePrecision,
      odometerKm:
        input.odometerKm === null ? null : String(Number(input.odometerKm)),
      notes: input.notes,
      isVoided: input.isVoided,
    };
    if (before.odometerKm !== null)
      before.odometerKm = String(Number(before.odometerKm));

    const changedFields = (Object.keys(after) as (keyof typeof after)[]).filter(
      (key) => before[key] !== after[key],
    );
    if (changedFields.length === 0) throw new MaintenanceError("NO_CHANGES");

    const versionNumber = latest.versionNumber + 1;
    await transaction.maintenanceEventVersion.create({
      data: {
        eventId,
        versionNumber,
        ...next,
        isVoided: input.isVoided,
        correctionReason: input.correctionReason,
        createdByUserId: actor.userId,
      },
    });

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.MAINTENANCE_EVENT_CORRECTED,
        targetType: "MaintenanceEvent",
        targetId: eventId,
        metadata: {
          vehicleId: identity.vehicleId,
          versionNumber,
          changedFields,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { eventId, versionNumber };
  });
}

export async function createMaintenanceCbsReading(
  actor: MaintenanceMutationContext,
  vehicleId: string,
  input: CreateCbsReadingInput,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: false,
      requireActiveVehicle: true,
    });

    const rule = await activeRuleOfVehicle(
      transaction,
      vehicleId,
      input.ruleId,
    );
    if (rule.kind !== "CBS")
      throw new MaintenanceError(
        "RULE_KIND_MISMATCH",
        "只有 CBS 规则可以录入 CBS 读数",
      );

    const reading = await transaction.maintenanceCbsReading.create({
      data: {
        ruleId: input.ruleId,
        observedOn: businessDateToDateColumn(input.observedOn),
        dueOn:
          input.dueOn === null ? null : businessDateToDateColumn(input.dueOn),
        remainingKm: input.remainingKm,
        odometerKm: input.odometerKm,
        notes: input.notes,
        createdByUserId: actor.userId,
      },
      select: { id: true },
    });

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.MAINTENANCE_CBS_RECORDED,
        targetType: "MaintenanceCbsReading",
        targetId: reading.id,
        metadata: { vehicleId, ruleId: input.ruleId },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { readingId: reading.id };
  });
}

async function loadImportContext(transaction: Tx, vehicleId: string) {
  const [rules, events] = await Promise.all([
    transaction.maintenanceRule.findMany({
      where: { vehicleId },
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { itemName: true, isActive: true, action: true, kind: true },
        },
      },
    }),
    transaction.maintenanceEvent.findMany({
      where: { vehicleId },
      select: {
        ruleId: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            kind: true,
            performedOn: true,
            odometerKm: true,
            isVoided: true,
          },
        },
      },
    }),
  ]);

  const ruleRefs = rules.flatMap((rule) =>
    rule.versions[0] ? [{ ...rule.versions[0], id: rule.id }] : [],
  );
  const existing = events.flatMap((event) => {
    const version = event.versions[0];
    if (!version || version.isVoided) return [];
    return [
      {
        ruleId: event.ruleId,
        kind: version.kind,
        performedOn:
          version.performedOn === null
            ? null
            : dateColumnToBusinessDate(version.performedOn),
        odometerKm:
          version.odometerKm === null ? null : version.odometerKm.toString(),
      },
    ];
  });

  return { ruleRefs, existing };
}

function checkImportKinds(
  preview: ReturnType<typeof previewImport>,
  ruleRefs: Array<{ id: string; action: string; kind: string }>,
) {
  for (const row of preview.rows) {
    if (row.errors.length > 0 || !row.ruleId || !row.kind) continue;
    const rule = ruleRefs.find((candidate) => candidate.id === row.ruleId)!;
    if (!eventKindAllowed(rule, row.kind)) {
      row.errors.push("该规则不接受这个类型");
      row.duplicate = false;
    }
  }

  preview.errorCount = preview.rows.filter(
    (row) => row.errors.length > 0,
  ).length;
  preview.duplicateCount = preview.rows.filter((row) => row.duplicate).length;
  preview.importableCount =
    preview.rows.length - preview.errorCount - preview.duplicateCount;
  return preview;
}

export async function previewMaintenanceImport(
  actor: MaintenanceMutationContext,
  vehicleId: string,
  csv: string,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    const { ruleRefs, existing } = await loadImportContext(
      transaction,
      vehicleId,
    );
    return checkImportKinds(previewImport(csv, ruleRefs, existing), ruleRefs);
  });
}

/**
 * Parses and validates again on the server (the preview is never trusted),
 * refuses the whole batch on any error, skips duplicates and writes the rest
 * in one transaction.
 */
export async function importMaintenanceEvents(
  actor: MaintenanceMutationContext,
  vehicleId: string,
  csv: string,
) {
  return getPrismaClient().$transaction(async (transaction) => {
    await lockMaintenanceActor(transaction, actor, vehicleId, {
      adminOnly: true,
      requireActiveVehicle: true,
    });
    const { ruleRefs, existing } = await loadImportContext(
      transaction,
      vehicleId,
    );
    const preview = checkImportKinds(
      previewImport(csv, ruleRefs, existing),
      ruleRefs,
    );

    if (preview.tooManyRows || preview.errorCount > 0) {
      throw new MaintenanceError("IMPORT_INVALID");
    }

    const rows = preview.rows.filter((row) => !row.duplicate);
    if (rows.length === 0) throw new MaintenanceError("IMPORT_EMPTY");

    for (const row of rows) {
      await transaction.maintenanceEvent.create({
        data: {
          vehicleId,
          ruleId: row.ruleId!,
          createdByUserId: actor.userId,
          versions: {
            create: {
              versionNumber: 1,
              ...eventVersionData({
                kind: row.kind!,
                performedOn: row.performedOn,
                datePrecision: row.datePrecision!,
                odometerKm: row.odometerKm,
                notes: row.notes,
              }),
              createdByUserId: actor.userId,
            },
          },
        },
      });
    }

    await appendAuditLog(
      {
        actorUserId: actor.userId,
        action: AuditAction.MAINTENANCE_EVENTS_IMPORTED,
        targetType: "Vehicle",
        targetId: vehicleId,
        metadata: {
          imported: rows.length,
          skippedDuplicates: preview.duplicateCount,
        },
        ipAddress: actor.ipAddress,
      },
      transaction,
    );

    return { imported: rows.length, skippedDuplicates: preview.duplicateCount };
  });
}
