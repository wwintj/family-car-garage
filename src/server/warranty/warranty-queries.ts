import "server-only";

import {
  businessDateOf,
  businessToday,
  dateColumnToBusinessDate,
} from "@/lib/business-date";
import { MONEY_SCALE, normalizeDecimal } from "@/lib/inventory-math";
import {
  packageUseBlocker,
  remainingUses,
  termStatus,
  type CoverageDto,
  type CoverageOptionsDto,
  type ServicePackageDto,
  type ServiceRecordCoverageDto,
  type TermAlertDto,
  type TermInput,
  type WarrantyClaimDto,
  type WarrantyPageDto,
  type WarrantyPolicyDto,
} from "@/lib/warranty-types";
import { getPrismaClient } from "@/server/db/prisma";
import { knowledgeVehicleWhere } from "@/server/knowledge/knowledge-actor";
import { loadOdometer } from "@/server/maintenance/maintenance-plans";

type Viewer = { id: string; role: "SUPER_ADMIN" | "FAMILY_ADMIN" | "MEMBER" };

const dateText = (value: Date | null) =>
  value === null ? null : dateColumnToBusinessDate(value);
const kmText = (value: unknown) =>
  value === null || value === undefined
    ? null
    : normalizeDecimal(String(value), 1);
const moneyText = (value: unknown) =>
  value === null || value === undefined
    ? null
    : normalizeDecimal(String(value), MONEY_SCALE);

function recordLabel(version: { title: string; occurredAt: Date } | undefined) {
  return version
    ? `${businessDateOf(version.occurredAt)} ${version.title}`
    : "维修记录";
}

const policySelect = {
  id: true,
  versions: {
    orderBy: { versionNumber: "desc" as const },
    take: 20,
    select: {
      versionNumber: true,
      kind: true,
      title: true,
      provider: true,
      contractNumber: true,
      startsOn: true,
      endsOn: true,
      startOdometerKm: true,
      endOdometerKm: true,
      coverage: true,
      exclusions: true,
      confirmation: true,
      confirmationNote: true,
      attachment: {
        select: { id: true, originalName: true, status: true },
      },
      notes: true,
      isVoided: true,
      reason: true,
      createdAt: true,
      createdBy: { select: { displayName: true } },
    },
  },
};

const packageSelect = {
  id: true,
  versions: {
    orderBy: { versionNumber: "desc" as const },
    take: 1,
    select: {
      versionNumber: true,
      name: true,
      provider: true,
      purchasedOn: true,
      pricePaid: true,
      validFrom: true,
      validUntil: true,
      mileageLimitKm: true,
      confirmation: true,
      attachment: {
        select: { id: true, originalName: true, status: true },
      },
      notes: true,
      isVoided: true,
      createdAt: true,
      createdBy: { select: { displayName: true } },
    },
  },
  items: {
    orderBy: { createdAt: "asc" as const },
    select: { id: true, name: true, quantity: true },
  },
};

function policyTerm(version: {
  startsOn: Date | null;
  endsOn: Date | null;
  endOdometerKm: unknown;
  isVoided: boolean;
}): TermInput {
  return {
    startsOn: dateText(version.startsOn),
    endsOn: dateText(version.endsOn),
    endKm: kmText(version.endOdometerKm),
    isVoided: version.isVoided,
  };
}

function packageTerm(version: {
  validFrom: Date | null;
  validUntil: Date | null;
  mileageLimitKm: unknown;
  isVoided: boolean;
}): TermInput {
  return {
    startsOn: dateText(version.validFrom),
    endsOn: dateText(version.validUntil),
    endKm: kmText(version.mileageLimitKm),
    isVoided: version.isVoided,
  };
}

/** Uses of each package entitlement that are not voided. */
async function usesByItem(itemIds: string[]): Promise<Map<string, number>> {
  if (itemIds.length === 0) return new Map();
  const rows = await getPrismaClient().serviceCoverage.groupBy({
    by: ["packageItemId"],
    where: { packageItemId: { in: itemIds }, voidedAt: null },
    _sum: { quantity: true },
  });
  return new Map(
    rows.flatMap((row) =>
      row.packageItemId ? [[row.packageItemId, row._sum.quantity ?? 0]] : [],
    ),
  );
}

type PolicyRow = {
  id: string;
  versions: Array<{
    versionNumber: number;
    kind: WarrantyPolicyDto["kind"];
    title: string;
    provider: string | null;
    contractNumber: string | null;
    startsOn: Date | null;
    endsOn: Date | null;
    startOdometerKm: unknown;
    endOdometerKm: unknown;
    coverage: string | null;
    exclusions: string | null;
    confirmation: WarrantyPolicyDto["confirmation"];
    confirmationNote: string | null;
    attachment: { id: string; originalName: string; status: string } | null;
    notes: string | null;
    isVoided: boolean;
    reason: string | null;
    createdAt: Date;
    createdBy: { displayName: string };
  }>;
};

function toPolicyDto(
  row: PolicyRow,
  today: string,
  currentKm: string | null,
): WarrantyPolicyDto | null {
  const latest = row.versions[0];
  if (!latest) return null;
  return {
    id: row.id,
    versionNumber: latest.versionNumber,
    kind: latest.kind,
    title: latest.title,
    provider: latest.provider,
    contractNumber: latest.contractNumber,
    startsOn: dateText(latest.startsOn),
    endsOn: dateText(latest.endsOn),
    startOdometerKm: kmText(latest.startOdometerKm),
    endOdometerKm: kmText(latest.endOdometerKm),
    coverage: latest.coverage,
    exclusions: latest.exclusions,
    confirmation: latest.confirmation,
    confirmationNote: latest.confirmationNote,
    attachment:
      latest.attachment && latest.attachment.status === "ACTIVE"
        ? { id: latest.attachment.id, name: latest.attachment.originalName }
        : null,
    notes: latest.notes,
    isVoided: latest.isVoided,
    status: termStatus(policyTerm(latest), today, currentKm),
    updatedAt: latest.createdAt.toISOString(),
    updatedByName: latest.createdBy.displayName,
    history: row.versions.map((version) => ({
      versionNumber: version.versionNumber,
      reason: version.reason,
      createdAt: version.createdAt.toISOString(),
      createdByName: version.createdBy.displayName,
    })),
  };
}

type PackageRow = {
  id: string;
  versions: Array<{
    versionNumber: number;
    name: string;
    provider: string | null;
    purchasedOn: Date | null;
    pricePaid: unknown;
    validFrom: Date | null;
    validUntil: Date | null;
    mileageLimitKm: unknown;
    confirmation: ServicePackageDto["confirmation"];
    attachment: { id: string; originalName: string; status: string } | null;
    notes: string | null;
    isVoided: boolean;
    createdAt: Date;
    createdBy: { displayName: string };
  }>;
  items: Array<{ id: string; name: string; quantity: number }>;
};

function toPackageDto(
  row: PackageRow,
  uses: Map<string, number>,
  today: string,
  currentKm: string | null,
): ServicePackageDto | null {
  const latest = row.versions[0];
  if (!latest) return null;
  return {
    id: row.id,
    versionNumber: latest.versionNumber,
    name: latest.name,
    provider: latest.provider,
    purchasedOn: dateText(latest.purchasedOn),
    pricePaid: moneyText(latest.pricePaid),
    validFrom: dateText(latest.validFrom),
    validUntil: dateText(latest.validUntil),
    mileageLimitKm: kmText(latest.mileageLimitKm),
    confirmation: latest.confirmation,
    attachment:
      latest.attachment && latest.attachment.status === "ACTIVE"
        ? { id: latest.attachment.id, name: latest.attachment.originalName }
        : null,
    notes: latest.notes,
    isVoided: latest.isVoided,
    status: termStatus(packageTerm(latest), today, currentKm),
    items: row.items.map((item) => {
      const used = uses.get(item.id) ?? 0;
      return {
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        used,
        remaining: remainingUses(item.quantity, used),
      };
    }),
    updatedAt: latest.createdAt.toISOString(),
    updatedByName: latest.createdBy.displayName,
  };
}

async function findVisibleVehicle(viewer: Viewer, vehicleId: string) {
  return getPrismaClient().vehicle.findFirst({
    where: { id: vehicleId, ...knowledgeVehicleWhere(viewer) },
    select: { id: true, name: true, status: true },
  });
}

/** Vehicle page "质保与套餐": everything plus statuses. null → 404. */
export async function getWarrantyPageForUser(
  viewer: Viewer,
  vehicleId: string,
  now: Date = new Date(),
): Promise<WarrantyPageDto | null> {
  const vehicle = await findVisibleVehicle(viewer, vehicleId);
  if (!vehicle) return null;

  const prisma = getPrismaClient();
  const today = businessToday(now);
  const [policies, packages, claims, attachments, records, odometer] =
    await Promise.all([
      prisma.warrantyPolicy.findMany({
        where: { vehicleId },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: policySelect,
      }),
      prisma.servicePackage.findMany({
        where: { vehicleId },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: packageSelect,
      }),
      prisma.warrantyClaim.findMany({
        where: { vehicleId },
        orderBy: { createdAt: "desc" },
        take: 200,
        select: {
          id: true,
          policyId: true,
          serviceRecordId: true,
          policy: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { title: true },
              },
            },
          },
          serviceRecord: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { title: true, occurredAt: true },
              },
            },
          },
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 20,
            select: {
              versionNumber: true,
              reportedOn: true,
              issue: true,
              status: true,
              approvedAmount: true,
              ownerPaid: true,
              notes: true,
              createdAt: true,
              createdBy: { select: { displayName: true } },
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
      loadOdometer(prisma, vehicleId),
    ]);

  const currentKm = odometer.current ? kmText(odometer.current.km) : null;
  const uses = await usesByItem(
    packages.flatMap((pack) => pack.items.map((item) => item.id)),
  );

  return {
    vehicle,
    currentKm,
    today,
    canManage: viewer.role === "SUPER_ADMIN",
    policies: policies.flatMap((row) => {
      const dto = toPolicyDto(row, today, currentKm);
      return dto ? [dto] : [];
    }),
    packages: packages.flatMap((row) => {
      const dto = toPackageDto(row, uses, today, currentKm);
      return dto ? [dto] : [];
    }),
    claims: claims.flatMap((claim): WarrantyClaimDto[] => {
      const latest = claim.versions[0];
      if (!latest) return [];
      const record = claim.serviceRecord?.versions[0];
      return [
        {
          id: claim.id,
          policyId: claim.policyId,
          policyTitle: claim.policy?.versions[0]?.title ?? null,
          serviceRecordId: claim.serviceRecordId,
          serviceRecordTitle: claim.serviceRecordId
            ? recordLabel(record)
            : null,
          versionNumber: latest.versionNumber,
          reportedOn: dateColumnToBusinessDate(latest.reportedOn),
          issue: latest.issue,
          status: latest.status,
          approvedAmount: moneyText(latest.approvedAmount),
          ownerPaid: moneyText(latest.ownerPaid),
          notes: latest.notes,
          history: claim.versions.map((version) => ({
            versionNumber: version.versionNumber,
            status: version.status,
            createdAt: version.createdAt.toISOString(),
            createdByName: version.createdBy.displayName,
          })),
        },
      ];
    }),
    attachments: attachments.map((file) => ({
      id: file.id,
      name: file.originalName,
    })),
    serviceRecords: records.map((record) => ({
      id: record.id,
      label: recordLabel(record.versions[0]),
    })),
  };
}

/**
 * What can bear a cost on this vehicle: packages usable on `serviceDate`
 * (null: any not voided), warranties not voided, and claims.
 */
export async function getCoverageOptions(
  vehicleId: string,
  serviceDate: string | null,
  serviceKm: string | null,
): Promise<CoverageOptionsDto> {
  const prisma = getPrismaClient();
  const [packages, policies, claims] = await Promise.all([
    prisma.servicePackage.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: packageSelect,
    }),
    prisma.warrantyPolicy.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "asc" },
      take: 100,
      select: {
        id: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            title: true,
            startsOn: true,
            endsOn: true,
            endOdometerKm: true,
            isVoided: true,
          },
        },
      },
    }),
    prisma.warrantyClaim.findMany({
      where: { vehicleId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        policyId: true,
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: { issue: true, reportedOn: true, status: true },
        },
      },
    }),
  ]);

  const today = serviceDate ?? businessToday();
  const uses = await usesByItem(
    packages.flatMap((pack) => pack.items.map((item) => item.id)),
  );

  return {
    packages: packages.flatMap((pack) => {
      const latest = pack.versions[0];
      if (!latest || latest.isVoided) return [];
      const term = packageTerm(latest);
      if (serviceDate && packageUseBlocker(term, serviceDate, serviceKm)) {
        return [];
      }
      return [
        {
          id: pack.id,
          name: latest.name,
          status: termStatus(term, today, serviceKm).state,
          items: pack.items.map((item) => ({
            id: item.id,
            name: item.name,
            remaining: remainingUses(item.quantity, uses.get(item.id) ?? 0),
          })),
        },
      ];
    }),
    policies: policies.flatMap((policy) => {
      const latest = policy.versions[0];
      if (!latest || latest.isVoided) return [];
      return [
        {
          id: policy.id,
          title: latest.title,
          status: termStatus(policyTerm(latest), today, serviceKm).state,
        },
      ];
    }),
    claims: claims.flatMap((claim) => {
      const latest = claim.versions[0];
      if (!latest || latest.status === "WITHDRAWN") return [];
      return [
        {
          id: claim.id,
          label: `${dateColumnToBusinessDate(latest.reportedOn)} ${latest.issue}`,
          policyId: claim.policyId,
        },
      ];
    }),
  };
}

/** Coverage section of a service record page. null → record not visible. */
export async function getServiceRecordCoverageForUser(
  viewer: Viewer,
  serviceRecordId: string,
): Promise<ServiceRecordCoverageDto | null> {
  const prisma = getPrismaClient();
  const record = await prisma.serviceRecord.findFirst({
    where: {
      id: serviceRecordId,
      vehicle: knowledgeVehicleWhere(viewer),
    },
    select: {
      vehicleId: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: { occurredAt: true, odometerKm: true },
      },
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { name: true, totalCost: true },
          },
        },
      },
      coverages: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          kind: true,
          serviceItemId: true,
          packageItem: {
            select: {
              name: true,
              packageId: true,
              package: {
                select: {
                  versions: {
                    orderBy: { versionNumber: "desc" },
                    take: 1,
                    select: { name: true },
                  },
                },
              },
            },
          },
          policyId: true,
          policy: {
            select: {
              versions: {
                orderBy: { versionNumber: "desc" },
                take: 1,
                select: { title: true },
              },
            },
          },
          claimId: true,
          quantity: true,
          estimatedValue: true,
          notes: true,
          createdAt: true,
          createdBy: { select: { displayName: true } },
          voidedAt: true,
          voidReason: true,
        },
      },
    },
  });
  if (!record) return null;

  const version = record.versions[0];
  const serviceDate = version ? businessDateOf(version.occurredAt) : null;
  const serviceKm = version ? kmText(version.odometerKm) : null;
  const items = record.items.map((item) => ({
    id: item.id,
    name: item.versions[0]?.name ?? "明细",
    totalCost: moneyText(item.versions[0]?.totalCost),
  }));
  const itemName = new Map(items.map((item) => [item.id, item.name]));

  const coverages: CoverageDto[] = record.coverages.map((coverage) => ({
    id: coverage.id,
    kind: coverage.kind,
    serviceItemId: coverage.serviceItemId,
    serviceItemName: coverage.serviceItemId
      ? (itemName.get(coverage.serviceItemId) ?? null)
      : null,
    packageId: coverage.packageItem?.packageId ?? null,
    packageName: coverage.packageItem?.package.versions[0]?.name ?? null,
    packageItemName: coverage.packageItem?.name ?? null,
    policyId: coverage.policyId,
    policyTitle: coverage.policy?.versions[0]?.title ?? null,
    claimId: coverage.claimId,
    quantity: coverage.quantity,
    estimatedValue: moneyText(coverage.estimatedValue),
    notes: coverage.notes,
    createdAt: coverage.createdAt.toISOString(),
    createdByName: coverage.createdBy.displayName,
    voided: coverage.voidedAt !== null,
    voidReason: coverage.voidReason,
  }));

  const coveredItems = new Set(
    coverages.flatMap((c) =>
      !c.voided && c.serviceItemId ? [c.serviceItemId] : [],
    ),
  );
  const paidButCovered = items
    .filter(
      (item) =>
        coveredItems.has(item.id) &&
        item.totalCost !== null &&
        item.totalCost !== "0.00",
    )
    .map((item) => item.name);

  return {
    coverages,
    options: await getCoverageOptions(record.vehicleId, serviceDate, serviceKm),
    items,
    paidButCovered,
    canVoid: viewer.role === "SUPER_ADMIN",
  };
}

/**
 * Expiring and expired warranties and packages over the vehicles a viewer
 * can see, computed on read (no stored reminders). Voided ones and those
 * expired more than 30 days ago are left out.
 */
export async function getTermAlertsForUser(
  viewer: Viewer,
  now: Date = new Date(),
  vehicleIds?: readonly string[],
): Promise<TermAlertDto[]> {
  const prisma = getPrismaClient();
  const vehicles = await prisma.vehicle.findMany({
    where: {
      ...knowledgeVehicleWhere(viewer),
      status: "ACTIVE",
      ...(vehicleIds ? { id: { in: [...vehicleIds] } } : {}),
    },
    select: { id: true, name: true },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  const today = businessToday(now);
  const alerts: TermAlertDto[] = [];

  for (const vehicle of vehicles) {
    const [policies, packages] = await Promise.all([
      prisma.warrantyPolicy.findMany({
        where: { vehicleId: vehicle.id },
        take: 100,
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: {
              title: true,
              startsOn: true,
              endsOn: true,
              endOdometerKm: true,
              isVoided: true,
              confirmation: true,
            },
          },
        },
      }),
      prisma.servicePackage.findMany({
        where: { vehicleId: vehicle.id },
        take: 100,
        select: {
          id: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: {
              name: true,
              validFrom: true,
              validUntil: true,
              mileageLimitKm: true,
              isVoided: true,
              confirmation: true,
            },
          },
        },
      }),
    ]);
    if (policies.length === 0 && packages.length === 0) continue;

    const odometer = await loadOdometer(prisma, vehicle.id);
    const currentKm = odometer.current ? kmText(odometer.current.km) : null;

    const push = (
      kind: TermAlertDto["kind"],
      id: string,
      title: string,
      term: TermInput,
      unconfirmed: boolean,
    ) => {
      const status = termStatus(term, today, currentKm);
      if (status.state !== "EXPIRING" && status.state !== "EXPIRED") return;
      if (
        status.state === "EXPIRED" &&
        status.daysLeft !== null &&
        status.daysLeft < -30
      ) {
        return;
      }
      alerts.push({
        vehicleId: vehicle.id,
        vehicleName: vehicle.name,
        kind,
        id,
        title,
        state: status.state,
        endsOn: term.endsOn,
        daysLeft: status.daysLeft,
        kmLeft: status.kmLeft,
        unconfirmed,
      });
    };

    for (const policy of policies) {
      const latest = policy.versions[0];
      if (!latest) continue;
      push(
        "WARRANTY",
        policy.id,
        latest.title,
        policyTerm(latest),
        latest.confirmation !== "CONFIRMED",
      );
    }
    for (const pack of packages) {
      const latest = pack.versions[0];
      if (!latest) continue;
      push(
        "PACKAGE",
        pack.id,
        latest.name,
        packageTerm(latest),
        latest.confirmation !== "CONFIRMED",
      );
    }
  }

  return alerts.sort((left, right) => {
    if (left.state !== right.state) return left.state === "EXPIRED" ? -1 : 1;
    return (left.daysLeft ?? 99999) - (right.daysLeft ?? 99999);
  });
}
