import "server-only";

import { businessDateOf, dateColumnToBusinessDate } from "@/lib/business-date";
import { FIT_STATUS_LABELS } from "@/lib/inventory-types";
import { MONEY_SCALE, normalizeDecimal } from "@/lib/inventory-math";
import {
  type ConfigDiffDto,
  type ModificationDetailDto,
  type ModificationLinkDto,
  type ModificationListDto,
  readCandidates,
} from "@/lib/modification-types";
import {
  getVehicleSpecDefinition,
  listSpecDefinitionsForPowertrain,
} from "@/lib/vehicle-spec-catalog";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";

type Viewer = { id: string; role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER" };

const moneyText = (value: unknown) =>
  value === null || value === undefined
    ? null
    : normalizeDecimal(String(value), MONEY_SCALE);

function withUnit(value: string | null, unit: string | null): string | null {
  if (value === null) return null;
  return unit ? `${value} ${unit}` : value;
}

async function findVisibleVehicle(viewer: Viewer, vehicleId: string) {
  return getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true, status: true, powertrain: true },
  });
}

type SpecState = {
  key: string;
  label: string;
  original: { value: string; unit: string | null } | null;
  current: { value: string; unit: string | null; versionId: string } | null;
};

/** Latest not-removed ORIGINAL and CURRENT value of every key of a vehicle. */
async function loadSpecStates(vehicleId: string): Promise<SpecState[]> {
  const specs = await getPrismaClient().vehicleSpecification.findMany({
    where: { vehicleId },
    select: {
      scope: true,
      key: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: {
          id: true,
          value: true,
          unit: true,
          customLabel: true,
          isRemoved: true,
        },
      },
    },
  });
  const byKey = new Map<string, SpecState>();
  for (const spec of specs) {
    const latest = spec.versions[0];
    const state = byKey.get(spec.key) ?? {
      key: spec.key,
      label:
        getVehicleSpecDefinition(spec.key)?.label ??
        latest?.customLabel ??
        spec.key,
      original: null,
      current: null,
    };
    if (latest && !latest.isRemoved && latest.value !== null) {
      if (spec.scope === "ORIGINAL") {
        state.original = { value: latest.value, unit: latest.unit };
      } else {
        state.current = {
          value: latest.value,
          unit: latest.unit,
          versionId: latest.id,
        };
      }
    }
    byKey.set(spec.key, state);
  }
  return [...byKey.values()];
}

/**
 * Factory vs current configuration, with the project that last set each
 * current value. Only keys whose values differ are marked.
 */
async function configDiff(vehicleId: string): Promise<ConfigDiffDto[]> {
  const states = await loadSpecStates(vehicleId);
  const versionIds = states.flatMap((s) =>
    s.current ? [s.current.versionId] : [],
  );
  const links =
    versionIds.length === 0
      ? []
      : await getPrismaClient().modificationLink.findMany({
          where: { specVersionId: { in: versionIds }, voidedAt: null },
          select: {
            specVersionId: true,
            projectId: true,
            project: {
              select: {
                versions: {
                  orderBy: { versionNumber: "desc" },
                  take: 1,
                  select: { title: true },
                },
              },
            },
          },
        });
  const linkByVersion = new Map(links.map((l) => [l.specVersionId, l]));

  return states
    .filter((state) => state.original || state.current)
    .map((state) => {
      const original = state.original
        ? withUnit(state.original.value, state.original.unit)
        : null;
      const current = state.current
        ? withUnit(state.current.value, state.current.unit)
        : null;
      const link = state.current
        ? linkByVersion.get(state.current.versionId)
        : undefined;
      return {
        key: state.key,
        label: state.label,
        original,
        current,
        differs: original !== null && current !== null && original !== current,
        projectId: link?.projectId ?? null,
        projectTitle: link?.project.versions[0]?.title ?? null,
      };
    })
    .sort(
      (left, right) =>
        Number(right.differs) - Number(left.differs) ||
        left.label.localeCompare(right.label, "zh-CN"),
    );
}

async function listParts() {
  const parts = await getPrismaClient().part.findMany({
    where: { isArchived: false },
    orderBy: { name: "asc" },
    take: 300,
    select: { id: true, name: true, brand: true },
  });
  return parts.map((part) => ({
    id: part.id,
    label: part.brand ? `${part.name}（${part.brand}）` : part.name,
  }));
}

/** Modification list and the factory / current comparison. null → 404. */
export async function getModificationListForUser(
  viewer: Viewer,
  vehicleId: string,
): Promise<ModificationListDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const [projects, diff, parts] = await Promise.all([
    getPrismaClient().modificationProject.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            title: true,
            status: true,
            budget: true,
            compliance: true,
            warrantyImpact: true,
            createdAt: true,
          },
        },
        _count: { select: { links: { where: { voidedAt: null } } } },
      },
    }),
    configDiff(vehicleId),
    listParts(),
  ]);

  return {
    vehicle: { id: vehicle.id, name: vehicle.name, status: vehicle.status },
    projects: projects.flatMap((project) => {
      const latest = project.versions[0];
      if (!latest) return [];
      return [
        {
          id: project.id,
          title: latest.title,
          status: latest.status,
          budget: moneyText(latest.budget),
          compliance: latest.compliance,
          warrantyImpact: latest.warrantyImpact,
          updatedAt: latest.createdAt.toISOString(),
          linkCount: project._count.links,
        },
      ];
    }),
    diff,
    parts,
  };
}

/** One project with its history, links and what can be linked. null → 404. */
export async function getModificationDetailForUser(
  viewer: Viewer,
  vehicleId: string,
  projectId: string,
): Promise<ModificationDetailDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const prisma = getPrismaClient();
  const project = await prisma.modificationProject.findFirst({
    where: { id: projectId, vehicleId },
    select: {
      id: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 50,
        select: {
          versionNumber: true,
          title: true,
          goal: true,
          status: true,
          budget: true,
          candidates: true,
          compliance: true,
          complianceNote: true,
          warrantyImpact: true,
          warrantyNote: true,
          notes: true,
          reason: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
        },
      },
      links: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          kind: true,
          serviceRecordId: true,
          serviceRecord: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { title: true, occurredAt: true },
              },
            },
          },
          installation: {
            select: {
              performedOn: true,
              position: true,
              action: true,
              partId: true,
              part: { select: { name: true } },
            },
          },
          attachment: { select: { id: true, originalName: true } },
          rule: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { itemName: true },
              },
            },
          },
          specVersion: {
            select: {
              value: true,
              unit: true,
              specification: { select: { key: true, scope: true } },
            },
          },
          note: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
          voidedAt: true,
          voidReason: true,
        },
      },
    },
  });
  const latest = project?.versions[0];
  if (!project || !latest) return null;

  const candidates = readCandidates(latest.candidates);
  const candidatePartIds = [
    ...new Set(candidates.flatMap((c) => (c.partId ? [c.partId] : []))),
  ];

  const vehicleHref = `/dashboard/vehicles/${encodeURIComponent(vehicleId)}`;
  const [records, installations, attachments, rules, parts, fits, specs] =
    await Promise.all([
      prisma.serviceRecord.findMany({
        where: { vehicleId },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { title: true, occurredAt: true },
          },
        },
      }),
      prisma.partInstallation.findMany({
        where: { vehicleId, voidedAt: null },
        orderBy: { performedOn: "desc" },
        take: 200,
        select: {
          id: true,
          performedOn: true,
          position: true,
          part: { select: { name: true } },
        },
      }),
      prisma.attachment.findMany({
        where: { vehicleId, status: "ACTIVE" },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: { id: true, originalName: true, mimeType: true },
      }),
      prisma.maintenanceRule.findMany({
        where: { vehicleId },
        orderBy: { createdAt: "asc" },
        take: 300,
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { itemName: true },
          },
        },
      }),
      listParts(),
      candidatePartIds.length === 0
        ? Promise.resolve([])
        : prisma.partCompatibility.findMany({
            where: { vehicleId, partId: { in: candidatePartIds } },
            orderBy: { createdAt: "desc" },
            select: { partId: true, status: true },
          }),
      loadSpecStates(vehicleId),
    ]);

  const candidateFits: Record<string, string> = {};
  for (const fit of fits) {
    if (!(fit.partId in candidateFits)) {
      candidateFits[fit.partId] = FIT_STATUS_LABELS[fit.status];
    }
  }
  for (const partId of candidatePartIds) {
    candidateFits[partId] ??= "未记录适配";
  }

  const links: ModificationLinkDto[] = project.links.map((link) => {
    let label = "";
    let href: string | null = null;
    switch (link.kind) {
      case "SERVICE_RECORD": {
        const v = link.serviceRecord?.versions[0];
        label = v ? `${businessDateOf(v.occurredAt)} ${v.title}` : "维修记录";
        href = `${vehicleHref}/service/${encodeURIComponent(link.serviceRecordId ?? "")}`;
        break;
      }
      case "INSTALLATION": {
        const i = link.installation;
        label = i
          ? `${dateColumnToBusinessDate(i.performedOn)} ${i.part.name}${i.position ? `（${i.position}）` : ""}`
          : "安装记录";
        href = i ? `/dashboard/parts/${encodeURIComponent(i.partId)}` : null;
        break;
      }
      case "PHOTO_BEFORE":
      case "PHOTO_AFTER":
      case "ATTACHMENT":
        label = link.attachment?.originalName ?? "附件";
        href = link.attachment
          ? `/api/attachments/${encodeURIComponent(link.attachment.id)}`
          : null;
        break;
      case "MAINTENANCE_RULE":
        label = link.rule?.versions[0]?.itemName ?? "保养规则";
        href = `${vehicleHref}/maintenance`;
        break;
      case "SPEC_CHANGE": {
        const s = link.specVersion;
        const name = s
          ? (getVehicleSpecDefinition(s.specification.key)?.label ??
            s.specification.key)
          : "配置";
        label = s ? `${name} → ${withUnit(s.value, s.unit) ?? "已移除"}` : name;
        href = `${vehicleHref}/profile`;
        break;
      }
    }
    return {
      id: link.id,
      kind: link.kind,
      label,
      href,
      note: link.note,
      createdAt: link.createdAt.toISOString(),
      createdByName: link.createdBy.displayName,
      voided: link.voidedAt !== null,
      voidReason: link.voidReason,
    };
  });

  const definitions = listSpecDefinitionsForPowertrain(vehicle.powertrain);
  const stateByKey = new Map(specs.map((s) => [s.key, s]));
  const specKeys = [
    ...definitions.map((definition) => ({
      key: definition.key,
      label: definition.label,
      units: [...definition.units],
    })),
    ...specs
      .filter((s) => s.key.startsWith("custom."))
      .map((s) => ({ key: s.key, label: s.label, units: [] as string[] })),
  ].map((entry) => {
    const state = stateByKey.get(entry.key);
    return {
      ...entry,
      original: state?.original?.value ?? null,
      originalUnit: state?.original?.unit ?? null,
      current: state?.current?.value ?? null,
      currentUnit: state?.current?.unit ?? null,
    };
  });

  return {
    vehicle: { id: vehicle.id, name: vehicle.name, status: vehicle.status },
    id: project.id,
    versionNumber: latest.versionNumber,
    fields: {
      title: latest.title,
      goal: latest.goal,
      status: latest.status,
      budget: moneyText(latest.budget),
      candidates,
      compliance: latest.compliance,
      complianceNote: latest.complianceNote,
      warrantyImpact: latest.warrantyImpact,
      warrantyNote: latest.warrantyNote,
      notes: latest.notes,
    },
    candidateFits,
    updatedAt: latest.createdAt.toISOString(),
    updatedByName: latest.createdBy.displayName,
    history: project.versions.map((version) => ({
      versionNumber: version.versionNumber,
      status: version.status,
      reason: version.reason,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdBy.displayName,
    })),
    links,
    canApplyConfig: viewer.role === "SUPER_ADMIN",
    canVoidLinks: viewer.role === "SUPER_ADMIN",
    options: {
      serviceRecords: records.map((record) => {
        const v = record.versions[0];
        return {
          id: record.id,
          label: v ? `${businessDateOf(v.occurredAt)} ${v.title}` : "维修记录",
        };
      }),
      installations: installations.map((i) => ({
        id: i.id,
        label: `${dateColumnToBusinessDate(i.performedOn)} ${i.part.name}${i.position ? `（${i.position}）` : ""}`,
      })),
      attachments: attachments.map((file) => ({
        id: file.id,
        label: `${file.originalName}${file.mimeType.startsWith("image/") ? "（图片）" : ""}`,
      })),
      rules: rules.map((rule) => ({
        id: rule.id,
        label: rule.versions[0]?.itemName ?? "保养规则",
      })),
      parts,
      specKeys,
    },
  };
}
