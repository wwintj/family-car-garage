"use client";

import { useState } from "react";
import { ArrowLeft, Plus } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { yuan } from "@/components/inventory/inventory-shared";
import { Button } from "@/components/ui/button";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  MODIFICATION_IMPACT_LABELS,
  MODIFICATION_STATUS_LABELS,
  type ModificationListDto,
} from "@/lib/modification-types";

import { ModificationDialog } from "./modification-form";

export function ModificationListPage({ data }: { data: ModificationListDto }) {
  const [creating, setCreating] = useState(0);
  const vehicleHref = `/dashboard/vehicles/${encodeURIComponent(data.vehicle.id)}`;
  const changed = data.diff.filter((row) => row.differs);

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-sm"
        href={vehicleHref}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {data.vehicle.name}
      </Link>
      <header className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            改装
          </h1>
          <p className="text-muted-foreground mt-2">
            从想法到完成的改装计划。原厂参数始终保留，当前配置变化可追溯到改装项目。
          </p>
        </div>
        {data.vehicle.status === "ACTIVE" ? (
          <Button onClick={() => setCreating((n) => n + 1)}>
            <Plus aria-hidden="true" className="size-4" />
            新建改装项目
          </Button>
        ) : null}
      </header>

      <section aria-labelledby="projects-heading" className="mt-8">
        <h2
          className="text-foreground text-lg font-semibold"
          id="projects-heading"
        >
          改装项目（{data.projects.length}）
        </h2>
        {data.projects.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">还没有改装项目。</p>
        ) : (
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {data.projects.map((project) => (
              <li key={project.id}>
                <Link
                  className="border-border bg-surface hover:border-primary block rounded-xl border p-4 shadow-sm transition-colors"
                  href={`${vehicleHref}/modifications/${encodeURIComponent(project.id)}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-foreground font-semibold break-words">
                      {project.title}
                    </p>
                    <Badge
                      tone={
                        project.status === "COMPLETED"
                          ? "success"
                          : project.status === "IN_PROGRESS"
                            ? "primary"
                            : "neutral"
                      }
                    >
                      {MODIFICATION_STATUS_LABELS[project.status]}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground mt-2 text-sm">
                    预算 {project.budget ? yuan(project.budget) : "未填"} · 合规{" "}
                    {MODIFICATION_IMPACT_LABELS[project.compliance]} · 质保{" "}
                    {MODIFICATION_IMPACT_LABELS[project.warrantyImpact]}
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {project.linkCount} 条关联 · 更新于{" "}
                    {formatBusinessDateTime(project.updatedAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="diff-heading" className="mt-10">
        <h2 className="text-foreground text-lg font-semibold" id="diff-heading">
          原厂与当前配置
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {changed.length > 0
            ? `有 ${changed.length} 项与原厂不同。`
            : "当前配置与原厂一致，或尚未记录。"}
          参数在“技术档案”里维护，改装项目可以一并更新当前配置。
        </p>
        {data.diff.length === 0 ? (
          <p className="text-muted-foreground mt-3 text-sm">
            还没有记录任何参数。
          </p>
        ) : (
          <div className="border-border bg-surface mt-4 overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-muted-foreground text-left">
                  <th className="px-4 py-2 font-normal">参数</th>
                  <th className="px-4 py-2 font-normal">原厂</th>
                  <th className="px-4 py-2 font-normal">当前</th>
                  <th className="px-4 py-2 font-normal">来自改装</th>
                </tr>
              </thead>
              <tbody>
                {data.diff.map((row) => (
                  <tr className="border-border border-t" key={row.key}>
                    <td className="text-foreground px-4 py-2">
                      {row.label}
                      {row.differs ? (
                        <span className="ml-2">
                          <Badge tone="primary">已变化</Badge>
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2">{row.original ?? "未记录"}</td>
                    <td className="px-4 py-2">{row.current ?? "未记录"}</td>
                    <td className="px-4 py-2">
                      {row.projectId ? (
                        <Link
                          className="text-primary underline-offset-2 hover:underline"
                          href={`${vehicleHref}/modifications/${encodeURIComponent(row.projectId)}`}
                        >
                          {row.projectTitle}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {creating > 0 ? (
        <ModificationDialog
          initial={null}
          key={creating}
          onOpenChange={(open) => {
            if (!open) setCreating(0);
          }}
          open
          parts={data.parts}
          projectId={null}
          vehicleId={data.vehicle.id}
        />
      ) : null}
    </div>
  );
}
