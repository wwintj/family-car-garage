import { Search } from "lucide-react";
import Link from "next/link";

import { Badge } from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  DOCUMENT_CATEGORY_LABELS,
  TRUST_LEVEL_LABELS,
  type KnowledgeSearchHitDto,
} from "@/lib/knowledge-types";

/** Server-rendered: a plain GET form, results as plain text. */
export function KnowledgeSearchPage({
  query,
  vehicleId,
  vehicles,
  hits,
  error,
}: {
  query: string;
  vehicleId: string;
  vehicles: { id: string; name: string }[];
  hits: KnowledgeSearchHitDto[] | null;
  error: string | null;
}) {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
        资料检索
      </h1>
      <p className="text-muted-foreground mt-2">
        在你能查看的车辆资料里搜索关键词，结果标出资料、版本和页码。
      </p>
      <form
        action="/dashboard/knowledge"
        className="mt-6 flex flex-col gap-3 sm:flex-row"
        method="get"
        role="search"
      >
        <label className="sr-only" htmlFor="knowledge-q">
          关键词
        </label>
        <Input
          autoComplete="off"
          className="sm:flex-1"
          defaultValue={query}
          id="knowledge-q"
          maxLength={100}
          name="q"
          placeholder="例如：机油、制动液、轮胎气压"
          type="search"
        />
        <label className="sr-only" htmlFor="knowledge-vehicle">
          车辆
        </label>
        <Select
          className="sm:w-48"
          defaultValue={vehicleId}
          id="knowledge-vehicle"
          name="vehicleId"
        >
          <option value="">全部车辆</option>
          {vehicles.map((vehicle) => (
            <option key={vehicle.id} value={vehicle.id}>
              {vehicle.name}
            </option>
          ))}
        </Select>
        <Button type="submit">
          <Search aria-hidden="true" className="size-4" />
          搜索
        </Button>
      </form>

      {error ? <p className="text-danger mt-6 text-sm">{error}</p> : null}

      {hits !== null ? (
        hits.length === 0 ? (
          <p className="text-muted-foreground mt-8 text-sm">
            没有找到匹配的资料。
          </p>
        ) : (
          <ol className="mt-8 space-y-4">
            {hits.map((hit) => (
              <li
                className="border-border bg-surface rounded-xl border p-4 shadow-sm"
                key={hit.chunkId}
              >
                <Link
                  className="text-foreground hover:text-primary font-medium break-words"
                  href={`/dashboard/vehicles/${encodeURIComponent(hit.vehicleId)}/documents/${encodeURIComponent(hit.documentId)}?chunk=${encodeURIComponent(hit.chunkId)}#chunk-${encodeURIComponent(hit.chunkId)}`}
                >
                  {hit.documentTitle}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge
                    tone={
                      hit.trustLevel === "OFFICIAL"
                        ? "success"
                        : hit.trustLevel === "THIRD_PARTY"
                          ? "primary"
                          : "neutral"
                    }
                  >
                    {TRUST_LEVEL_LABELS[hit.trustLevel]}
                  </Badge>
                  <Badge>{DOCUMENT_CATEGORY_LABELS[hit.category]}</Badge>
                  <span className="text-muted-foreground">
                    {hit.vehicleName} · 第 {hit.versionNumber} 版
                    {hit.pageNumber !== null
                      ? ` · 第 ${hit.pageNumber} 页`
                      : ""}
                    {hit.sectionTitle ? ` · ${hit.sectionTitle}` : ""}
                  </span>
                </div>
                <p className="text-muted-foreground mt-2 text-sm break-words whitespace-pre-wrap">
                  {hit.snippet}
                </p>
              </li>
            ))}
          </ol>
        )
      ) : null}
    </div>
  );
}
