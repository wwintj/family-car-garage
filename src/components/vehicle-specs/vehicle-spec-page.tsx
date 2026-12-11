"use client";

import { useState } from "react";
import { ArrowLeft, ClipboardList, Pencil, Plus } from "lucide-react";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  SpecDialog,
  type SpecDialogTarget,
} from "@/components/vehicle-specs/spec-dialog";
import { VehicleStatusBadge } from "@/components/vehicles/vehicle-status-badge";
import {
  VEHICLE_SPEC_CATALOG,
  VEHICLE_SPEC_GROUPS,
  VEHICLE_SPEC_GROUP_LABELS,
  VEHICLE_SPEC_SOURCE_LABELS,
  type VehicleSpecGroup,
  type VehicleSpecScope,
} from "@/lib/vehicle-spec-catalog";
import type {
  VehicleSpecEntryDto,
  VehicleSpecPageDto,
} from "@/lib/vehicle-spec-types";
import { cn } from "@/lib/utils";

type SpecRow = {
  key: string;
  label: string;
  group: VehicleSpecGroup;
  ORIGINAL?: VehicleSpecEntryDto;
  CURRENT?: VehicleSpecEntryDto;
};

const CATALOG_ORDER = new Map(
  VEHICLE_SPEC_CATALOG.map((definition, index) => [definition.key, index]),
);

function isPresent(entry: VehicleSpecEntryDto | undefined) {
  return entry !== undefined && !entry.latest.isRemoved;
}

function buildRows(specs: readonly VehicleSpecEntryDto[]): SpecRow[] {
  const rows = new Map<string, SpecRow>();

  for (const spec of specs) {
    const row = rows.get(spec.key) ?? {
      key: spec.key,
      label: spec.label,
      group: spec.group,
    };

    row[spec.scope] = spec;
    rows.set(spec.key, row);
  }

  return [...rows.values()]
    .filter((row) => isPresent(row.ORIGINAL) || isPresent(row.CURRENT))
    .sort(
      (left, right) =>
        (CATALOG_ORDER.get(left.key) ?? Number.MAX_SAFE_INTEGER) -
          (CATALOG_ORDER.get(right.key) ?? Number.MAX_SAFE_INTEGER) ||
        left.label.localeCompare(right.label, "zh-CN"),
    );
}

function SpecValue({
  entry,
  fallback,
}: {
  entry: VehicleSpecEntryDto | undefined;
  fallback: string;
}) {
  if (!entry || entry.latest.isRemoved) {
    return <span className="text-muted-foreground">{fallback}</span>;
  }

  const { latest } = entry;

  return (
    <span className="block min-w-0">
      <span className="text-foreground font-medium break-words">
        {latest.value}
        {latest.unit ? ` ${latest.unit}` : ""}
      </span>
      <span className="mt-1 flex flex-wrap gap-1.5">
        <span className="bg-surface-soft text-muted-foreground rounded-full px-2 py-0.5 text-xs">
          {VEHICLE_SPEC_SOURCE_LABELS[latest.source]}
        </span>
        {latest.confirmation === "UNCONFIRMED" ? (
          <span className="bg-danger-soft text-danger rounded-full px-2 py-0.5 text-xs">
            待核实
          </span>
        ) : null}
        {latest.versionNumber > 1 ? (
          <span className="text-muted-foreground text-xs">
            Version {latest.versionNumber}
          </span>
        ) : null}
      </span>
      {latest.sourceNote ? (
        <span className="text-muted-foreground mt-1 block text-xs break-words">
          {latest.sourceNote}
        </span>
      ) : null}
    </span>
  );
}

export function VehicleSpecPage({
  data,
  canEdit,
}: {
  data: VehicleSpecPageDto;
  canEdit: boolean;
}) {
  const { vehicle } = data;
  const editable = canEdit && vehicle.status === "ACTIVE";
  const rows = buildRows(data.specs);
  const [target, setTarget] = useState<SpecDialogTarget | null>(null);

  function openEditor(row: SpecRow, scope: VehicleSpecScope) {
    setTarget({
      scope,
      key: row.key,
      customLabel: row.group === "CUSTOM" ? row.label : null,
      entry: row[scope],
      otherScopeEntry:
        scope === "CURRENT" && !isPresent(row.CURRENT)
          ? row.ORIGINAL
          : undefined,
    });
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className={cn(buttonVariants({ variant: "ghost" }), "-ml-3")}
        href={`/dashboard/vehicles/${vehicle.id}`}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        返回车辆详情
      </Link>

      <header className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-foreground min-w-0 text-2xl font-semibold tracking-tight break-words sm:text-3xl">
              {vehicle.name} · 技术档案
            </h1>
            <VehicleStatusBadge status={vehicle.status} />
          </div>
          <p className="text-muted-foreground mt-2 break-words">
            原厂参数和当前配置分开记录。改装后只更新“当前”，原厂值保留。
          </p>
        </div>
        {editable ? (
          <Button onClick={() => setTarget({ scope: "ORIGINAL", key: null })}>
            <Plus aria-hidden="true" className="size-4" />
            添加参数
          </Button>
        ) : null}
      </header>

      {vehicle.status !== "ACTIVE" ? (
        <div className="border-border bg-surface-soft text-muted-foreground mt-6 rounded-xl border px-4 py-3 text-sm">
          该车辆已归档，技术档案只读。
        </div>
      ) : null}

      {rows.length === 0 ? (
        <div className="border-border bg-surface mt-8 rounded-xl border px-6 py-12 text-center shadow-sm">
          <ClipboardList
            aria-hidden="true"
            className="text-primary mx-auto size-9"
          />
          <h2 className="text-foreground mt-4 font-semibold">还没有技术参数</h2>
          <p className="text-muted-foreground mt-2 text-sm">
            {editable
              ? "可以从车门铭牌、用户手册或购车资料手动填写，不依赖在线 VIN 查询。"
              : "管理员填写后会显示在这里。"}
          </p>
        </div>
      ) : (
        VEHICLE_SPEC_GROUPS.map((group) => {
          const groupRows = rows.filter((row) => row.group === group);

          if (groupRows.length === 0) {
            return null;
          }

          return (
            <section
              aria-labelledby={`spec-group-${group}`}
              className="border-border bg-surface mt-8 rounded-xl border p-5 shadow-sm sm:p-7"
              key={group}
            >
              <h2
                className="text-foreground text-lg font-semibold"
                id={`spec-group-${group}`}
              >
                {VEHICLE_SPEC_GROUP_LABELS[group]}
              </h2>
              <div className="text-muted-foreground mt-4 hidden grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)] gap-4 text-xs sm:grid">
                <span>参数</span>
                <span>原厂</span>
                <span>当前</span>
              </div>
              <ul className="divide-border mt-2 divide-y">
                {groupRows.map((row) => (
                  <li
                    className="grid gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)] sm:gap-4"
                    key={row.key}
                  >
                    <span className="text-foreground text-sm font-medium break-words">
                      {row.label}
                    </span>
                    {(["ORIGINAL", "CURRENT"] as const).map((scope) => (
                      <div
                        className="flex min-w-0 items-start gap-2"
                        key={scope}
                      >
                        <span className="text-muted-foreground w-10 shrink-0 text-xs sm:hidden">
                          {scope === "ORIGINAL" ? "原厂" : "当前"}
                        </span>
                        <div className="min-w-0 flex-1 text-sm">
                          <SpecValue
                            entry={row[scope]}
                            fallback={
                              scope === "CURRENT" && isPresent(row.ORIGINAL)
                                ? "同原厂"
                                : "未填写"
                            }
                          />
                        </div>
                        {editable ? (
                          <Button
                            aria-label={`编辑${row.label}（${scope === "ORIGINAL" ? "原厂" : "当前"}）`}
                            className="size-9 shrink-0"
                            onClick={() => openEditor(row, scope)}
                            size="icon"
                            variant="ghost"
                          >
                            <Pencil aria-hidden="true" className="size-4" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          );
        })
      )}

      {target ? (
        <SpecDialog
          key={`${target.scope}:${target.key ?? "new"}`}
          onOpenChange={(open) => {
            if (!open) setTarget(null);
          }}
          open
          powertrain={vehicle.powertrain}
          target={target}
          vehicleId={vehicle.id}
        />
      ) : null}
    </div>
  );
}
