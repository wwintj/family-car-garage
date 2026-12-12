"use client";

import { useId, useState } from "react";
import { Plus } from "lucide-react";
import Link from "next/link";

import { Badge, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { formatBusinessDateTime } from "@/lib/business-time";
import {
  SHOPPING_STATUS_LABELS,
  channelLabel,
  type ShoppingPageDto,
} from "@/lib/inventory-types";

import { InventoryTabs, ProductLink, qty, unitCost } from "./inventory-shared";

function AddItemDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [form, setForm] = useState({ name: "", quantity: "", notes: "" });
  const formId = `${id}-item`;

  return (
    <Dialog
      className="max-w-md"
      description="不在目录里的东西也可以先记下来。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="加入采购准备清单"
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void submit(
            "/api/part-shopping-items",
            "POST",
            {
              partId: null,
              name: form.name,
              quantity: form.quantity || null,
              notes: form.notes || null,
            },
            "已加入采购准备清单",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-name`}
          label="名称"
          maxLength={120}
          onChange={(value) => setForm((state) => ({ ...state, name: value }))}
          required
          value={form.name}
        />
        <TextField
          id={`${id}-qty`}
          inputMode="decimal"
          label="数量（可选）"
          onChange={(value) =>
            setForm((state) => ({ ...state, quantity: value }))
          }
          value={form.quantity}
        />
        <TextField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={500}
          onChange={(value) => setForm((state) => ({ ...state, notes: value }))}
          value={form.notes}
        />
      </form>
    </Dialog>
  );
}

export function ShoppingPage({ data }: { data: ShoppingPageDto }) {
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [adding, setAdding] = useState(false);
  const open = data.items.filter((item) => item.status === "OPEN");
  const closed = data.items.filter((item) => item.status !== "OPEN");

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            零件库存
          </h1>
          <p className="text-muted-foreground mt-2">
            现存低于阈值的零件会列在这里。系统不会自动下单，也不会访问电商网站。
          </p>
        </div>
        <Button onClick={() => setAdding(true)} variant="outline">
          <Plus aria-hidden="true" className="size-4" />
          手动加入清单
        </Button>
      </header>

      <InventoryTabs />
      {error ? (
        <div className="mt-4">
          <InlineAlert message={error} variant="error" />
        </div>
      ) : null}

      <section aria-labelledby="low-heading" className="mt-6">
        <h2 className="text-foreground font-semibold" id="low-heading">
          需要补货（{data.lowStock.length}）
        </h2>
        {data.lowStock.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">
            没有低于阈值的零件（只统计设置了低库存阈值的零件）。
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {data.lowStock.map((item) => (
              <li
                className="border-border bg-surface rounded-xl border p-4 shadow-sm"
                key={item.partId}
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <Link
                      className="text-foreground font-medium hover:underline"
                      href={`/dashboard/parts/${encodeURIComponent(item.partId)}`}
                    >
                      {item.name}
                    </Link>
                    <p className="text-muted-foreground mt-1">
                      现存 {qty(item.onHand, item.stockUnit)}，阈值{" "}
                      {qty(item.threshold, item.stockUnit)}
                    </p>
                    {item.lastPurchase ? (
                      <p className="text-muted-foreground mt-1">
                        上次：{item.lastPurchase.purchasedOn}{" "}
                        {channelLabel(
                          item.lastPurchase.channel,
                          item.lastPurchase.channelName,
                        )}
                        {item.lastPurchase.sellerName
                          ? ` · ${item.lastPurchase.sellerName}`
                          : ""}{" "}
                        · {unitCost(item.lastPurchase.unitCost)} /{" "}
                        {item.stockUnit}
                        {item.lastPurchase.productUrl ? (
                          <>
                            {" · "}
                            <ProductLink url={item.lastPurchase.productUrl} />
                          </>
                        ) : null}
                      </p>
                    ) : (
                      <p className="text-muted-foreground mt-1">
                        还没有采购记录
                      </p>
                    )}
                  </div>
                  {item.onList ? (
                    <Badge tone="primary">已在清单</Badge>
                  ) : (
                    <Button
                      disabled={isPending}
                      onClick={() =>
                        void submit(
                          "/api/part-shopping-items",
                          "POST",
                          {
                            partId: item.partId,
                            name: null,
                            quantity: null,
                            notes: null,
                          },
                          "已加入采购准备清单",
                        )
                      }
                      size="sm"
                      variant="outline"
                    >
                      加入清单
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="list-heading" className="mt-8">
        <h2 className="text-foreground font-semibold" id="list-heading">
          采购准备清单（{open.length}）
        </h2>
        {open.length === 0 ? (
          <p className="text-muted-foreground mt-2 text-sm">清单是空的。</p>
        ) : (
          <ul className="divide-border border-border bg-surface mt-3 divide-y rounded-xl border">
            {open.map((item) => (
              <li
                className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                key={item.id}
              >
                <div className="text-sm">
                  <p className="text-foreground font-medium">
                    {item.partId ? (
                      <Link
                        className="hover:underline"
                        href={`/dashboard/parts/${encodeURIComponent(item.partId)}`}
                      >
                        {item.name}
                      </Link>
                    ) : (
                      item.name
                    )}
                    {item.quantity ? ` × ${qty(item.quantity)}` : ""}
                  </p>
                  <p className="text-muted-foreground mt-0.5 text-xs">
                    {item.createdByName} ·{" "}
                    {formatBusinessDateTime(item.createdAt)}
                    {item.notes ? ` · ${item.notes}` : ""}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    disabled={isPending}
                    onClick={() =>
                      void submit(
                        `/api/part-shopping-items/${encodeURIComponent(item.id)}`,
                        "PATCH",
                        { status: "PURCHASED" },
                        "已标记为已购买",
                      )
                    }
                    size="sm"
                    variant="outline"
                  >
                    已购买
                  </Button>
                  <Button
                    disabled={isPending}
                    onClick={() =>
                      void submit(
                        `/api/part-shopping-items/${encodeURIComponent(item.id)}`,
                        "PATCH",
                        { status: "CANCELLED" },
                        "已取消",
                      )
                    }
                    size="sm"
                    variant="ghost"
                  >
                    取消
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {closed.length > 0 ? (
          <details className="mt-4">
            <summary className="text-muted-foreground cursor-pointer text-sm">
              已处理（{closed.length}）
            </summary>
            <ul className="mt-2 space-y-1 text-sm">
              {closed.map((item) => (
                <li className="text-muted-foreground" key={item.id}>
                  {item.name}
                  {item.quantity ? ` × ${qty(item.quantity)}` : ""} ·{" "}
                  {SHOPPING_STATUS_LABELS[item.status]}
                  {item.closedAt
                    ? ` · ${formatBusinessDateTime(item.closedAt)}`
                    : ""}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {adding ? <AddItemDialog onOpenChange={setAdding} open={adding} /> : null}
    </div>
  );
}
