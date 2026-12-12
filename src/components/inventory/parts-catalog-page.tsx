"use client";

import { useState } from "react";
import { Package, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PART_CATEGORY_LABELS,
  PART_QUALITY_LABELS,
  type PartListItemDto,
} from "@/lib/inventory-types";

import { PartDialog } from "./inventory-dialogs";
import { InventoryTabs, qty } from "./inventory-shared";

export function PartsCatalogPage({
  parts,
  query,
  lowOnly,
  includeArchived,
}: {
  parts: PartListItemDto[];
  query: string;
  lowOnly: boolean;
  includeArchived: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(query);

  function navigate(next: { q?: string; low?: boolean; archived?: boolean }) {
    const params = new URLSearchParams();
    const q = next.q ?? search;
    if (q.trim()) params.set("q", q.trim());
    if (next.low ?? lowOnly) params.set("low", "1");
    if (next.archived ?? includeArchived) params.set("archived", "1");
    const text = params.toString();
    router.push(text ? `/dashboard/parts?${text}` : "/dashboard/parts");
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            零件库存
          </h1>
          <p className="text-muted-foreground mt-2">
            家庭共用的零件目录、批次库存和采购记录；与车辆相关的内容只显示你有权限的车辆。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className="border-border hover:bg-surface-soft inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-sm font-medium"
            href="/dashboard/parts/purchases?new=1"
          >
            录入采购
          </Link>
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            新建零件
          </Button>
        </div>
      </header>

      <InventoryTabs />

      <form
        className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ q: search });
        }}
        role="search"
      >
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            aria-label="搜索零件"
            className="pl-9"
            maxLength={80}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="名称、品牌、OEM / 制造商编号、规格"
            value={search}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            checked={lowOnly}
            className="accent-primary size-4"
            onChange={(event) => navigate({ low: event.target.checked })}
            type="checkbox"
          />
          只看需要补货
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            checked={includeArchived}
            className="accent-primary size-4"
            onChange={(event) => navigate({ archived: event.target.checked })}
            type="checkbox"
          />
          含已归档
        </label>
      </form>

      {parts.length === 0 ? (
        <div className="border-border text-muted-foreground mt-6 rounded-xl border border-dashed p-8 text-center text-sm">
          <Package aria-hidden="true" className="mx-auto mb-3 size-6" />
          {query || lowOnly
            ? "没有符合条件的零件。"
            : "还没有零件。先新建零件，再录入采购入库。"}
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {parts.map((part) => (
            <li key={part.id}>
              <Link
                className="border-border bg-surface hover:border-primary/50 block rounded-xl border p-4 shadow-sm transition-colors"
                href={`/dashboard/parts/${encodeURIComponent(part.id)}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-medium">
                      {part.name}
                    </p>
                    <p className="text-muted-foreground mt-1 truncate text-xs">
                      {[
                        PART_CATEGORY_LABELS[part.category],
                        PART_QUALITY_LABELS[part.quality],
                        part.brand,
                        part.oemNumber ? `OEM ${part.oemNumber}` : null,
                        part.specification,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-foreground font-semibold tabular-nums">
                      {qty(part.onHand, part.stockUnit)}
                    </p>
                    <div className="mt-1 flex justify-end gap-1">
                      {part.isLow ? (
                        <Badge tone="danger">需要补货</Badge>
                      ) : null}
                      {part.isArchived ? <Badge>已归档</Badge> : null}
                    </div>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {creating ? (
        <PartDialog
          onCreated={(partId) =>
            router.push(`/dashboard/parts/${encodeURIComponent(partId)}`)
          }
          onOpenChange={setCreating}
          open={creating}
          part={null}
        />
      ) : null}
    </div>
  );
}
