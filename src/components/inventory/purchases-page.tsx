"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge, Field, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { ShopShareImport } from "@/components/inventory/shop-share-import";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { businessToday } from "@/lib/business-date";
import { stockQuantityOf } from "@/lib/inventory-math";
import {
  PART_CONDITION_LABELS,
  PART_CONDITIONS,
  PURCHASE_CHANNEL_LABELS,
  PURCHASE_CHANNELS,
  channelLabel,
  type PartConditionName,
  type PartOptionDto,
  type PurchaseChannelName,
  type PurchaseDto,
  type VehicleOptionDto,
} from "@/lib/inventory-types";

import { ReasonDialog } from "./inventory-dialogs";
import {
  InventoryTabs,
  ProductLink,
  newIdempotencyKey,
  qty,
  unitCost,
  vehicleLabel,
  yuan,
} from "./inventory-shared";

type LineForm = {
  key: string;
  partId: string;
  purchaseQuantity: string;
  purchaseUnit: string;
  unitsPerPurchaseUnit: string;
  lineTotal: string;
};

function previewStock(line: LineForm): string | null {
  try {
    return stockQuantityOf(
      line.purchaseQuantity || "0",
      line.unitsPerPurchaseUnit || "1",
    );
  } catch {
    return null;
  }
}

function PurchaseDialog({
  parts,
  vehicles,
  vouchers,
  open,
  onOpenChange,
}: {
  parts: PartOptionDto[];
  vehicles: VehicleOptionDto[];
  vouchers: { id: string; vehicleId: string; name: string }[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [key, setKey] = useState(newIdempotencyKey);
  const unitOf = (partId: string) =>
    parts.find((part) => part.id === partId)?.stockUnit ?? "";
  const newLine = (): LineForm => ({
    key: newIdempotencyKey(),
    partId: parts[0]?.id ?? "",
    purchaseQuantity: "1",
    purchaseUnit: unitOf(parts[0]?.id ?? ""),
    unitsPerPurchaseUnit: "1",
    lineTotal: "",
  });
  const [lines, setLines] = useState<LineForm[]>(() => [newLine()]);
  const [form, setForm] = useState({
    channel: "TAOBAO" as PurchaseChannelName,
    channelName: "",
    orderNumber: "",
    productUrl: "",
    shareCode: "",
    sellerName: "",
    purchasedOn: businessToday(),
    paidOn: businessToday(),
    shippingFee: "",
    condition: "NEW" as PartConditionName,
    warrantyNote: "",
    notes: "",
    location: "",
    vehicleId: "",
    voucherAttachmentId: "",
  });
  const update = <K extends keyof typeof form>(
    name: K,
    value: (typeof form)[K],
  ) => setForm((state) => ({ ...state, [name]: value }));
  const updateLine = (index: number, patch: Partial<LineForm>) =>
    setLines((state) =>
      state.map((line, position) =>
        position === index ? { ...line, ...patch } : line,
      ),
    );
  const formId = `${id}-purchase`;
  const vehicleVouchers = vouchers.filter(
    (voucher) => voucher.vehicleId === form.vehicleId,
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      "/api/part-purchases",
      "POST",
      {
        idempotencyKey: key,
        channel: form.channel,
        channelName: form.channelName || null,
        orderNumber: form.orderNumber || null,
        productUrl: form.productUrl || null,
        shareCode: form.shareCode || null,
        sellerName: form.sellerName || null,
        purchasedOn: form.purchasedOn,
        paidOn: form.paidOn || null,
        shippingFee: form.shippingFee || null,
        condition: form.condition,
        warrantyNote: form.warrantyNote || null,
        notes: form.notes || null,
        location: form.location || null,
        vehicleId: form.vehicleId || null,
        voucherAttachmentId: form.voucherAttachmentId || null,
        lines: lines.map((line) => ({
          partId: line.partId,
          purchaseQuantity: line.purchaseQuantity,
          purchaseUnit: line.purchaseUnit,
          unitsPerPurchaseUnit: line.unitsPerPurchaseUnit || "1",
          lineTotal: line.lineTotal,
        })),
      },
      "采购已保存并入库",
      () => {
        setKey(newIdempotencyKey());
        onOpenChange(false);
      },
    );
  }

  return (
    <Dialog
      className="max-w-3xl"
      description="保存后每一行自动入库为一个批次；运费按金额分摊进单位成本。链接只保存，不会被系统访问。"
      footer={
        <DialogFooter
          formId={formId}
          isPending={isPending}
          onCancel={() => onOpenChange(false)}
          submitLabel="保存并入库"
        />
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="录入采购"
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <ShopShareImport
          idPrefix={id}
          onApply={(result) =>
            setForm((state) => ({
              ...state,
              channel: result.channel ?? state.channel,
              productUrl: result.productUrl ?? state.productUrl,
              shareCode: result.shareCode ?? state.shareCode,
              notes:
                result.title && !state.notes
                  ? `商品：${result.title}`
                  : state.notes,
            }))
          }
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id={`${id}-channel`} label="渠道">
            <Select
              id={`${id}-channel`}
              onChange={(event) =>
                update("channel", event.target.value as PurchaseChannelName)
              }
              value={form.channel}
            >
              {PURCHASE_CHANNELS.map((value) => (
                <option key={value} value={value}>
                  {PURCHASE_CHANNEL_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
          {form.channel === "OTHER" ? (
            <TextField
              id={`${id}-cname`}
              label="渠道名称"
              maxLength={40}
              onChange={(value) => update("channelName", value)}
              value={form.channelName}
            />
          ) : null}
          <TextField
            id={`${id}-seller`}
            label="卖家（可选）"
            maxLength={120}
            onChange={(value) => update("sellerName", value)}
            value={form.sellerName}
          />
          <TextField
            id={`${id}-order`}
            label="订单号（可选）"
            maxLength={80}
            onChange={(value) => update("orderNumber", value)}
            value={form.orderNumber}
          />
          <TextField
            id={`${id}-date`}
            label="购买日期"
            onChange={(value) => update("purchasedOn", value)}
            required
            type="date"
            value={form.purchasedOn}
          />
          <TextField
            id={`${id}-paid`}
            label="付款日期（可选）"
            onChange={(value) => update("paidOn", value)}
            type="date"
            value={form.paidOn}
          />
          <Field id={`${id}-cond`} label="新旧">
            <Select
              id={`${id}-cond`}
              onChange={(event) =>
                update("condition", event.target.value as PartConditionName)
              }
              value={form.condition}
            >
              {PART_CONDITIONS.map((value) => (
                <option key={value} value={value}>
                  {PART_CONDITION_LABELS[value]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            hint="只支持 http / https"
            id={`${id}-url`}
            label="商品链接（可选）"
            maxLength={2048}
            onChange={(value) => update("productUrl", value)}
            value={form.productUrl}
          />
          <TextField
            id={`${id}-code`}
            label="口令（可选）"
            maxLength={500}
            onChange={(value) => update("shareCode", value)}
            value={form.shareCode}
          />
        </div>

        <fieldset className="border-border rounded-lg border p-3">
          <legend className="text-foreground px-1 text-sm font-medium">
            明细
          </legend>
          {parts.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              目录里还没有零件，请先到“零件目录”新建。
            </p>
          ) : null}
          <ul className="space-y-3">
            {lines.map((line, index) => {
              const stock = previewStock(line);
              const unit = unitOf(line.partId);
              return (
                <li
                  className="border-border space-y-2 border-b pb-3 last:border-0"
                  key={line.key}
                >
                  <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] sm:items-end">
                    <Field id={`${id}-p${index}`} label="零件">
                      <Select
                        id={`${id}-p${index}`}
                        onChange={(event) =>
                          updateLine(index, {
                            partId: event.target.value,
                            purchaseUnit: unitOf(event.target.value),
                          })
                        }
                        required
                        value={line.partId}
                      >
                        {parts.map((part) => (
                          <option key={part.id} value={part.id}>
                            {part.name}
                            {part.oemNumber ? ` (${part.oemNumber})` : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <TextField
                      id={`${id}-q${index}`}
                      inputMode="decimal"
                      label="数量"
                      onChange={(value) =>
                        updateLine(index, { purchaseQuantity: value })
                      }
                      required
                      value={line.purchaseQuantity}
                    />
                    <TextField
                      id={`${id}-u${index}`}
                      label="购买单位"
                      maxLength={20}
                      onChange={(value) =>
                        updateLine(index, { purchaseUnit: value })
                      }
                      required
                      value={line.purchaseUnit}
                    />
                    <TextField
                      id={`${id}-f${index}`}
                      inputMode="decimal"
                      label={`每单位 = ? ${unit}`}
                      onChange={(value) =>
                        updateLine(index, { unitsPerPurchaseUnit: value })
                      }
                      value={line.unitsPerPurchaseUnit}
                    />
                    <TextField
                      id={`${id}-t${index}`}
                      inputMode="decimal"
                      label="成交价（元）"
                      onChange={(value) =>
                        updateLine(index, { lineTotal: value })
                      }
                      required
                      value={line.lineTotal}
                    />
                    <Button
                      aria-label={`删除第 ${index + 1} 行`}
                      disabled={lines.length === 1}
                      onClick={() =>
                        setLines((state) =>
                          state.filter((_, position) => position !== index),
                        )
                      }
                      size="icon"
                      variant="ghost"
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {stock === null
                      ? "换算后的库存数量超过 3 位小数，请检查换算系数"
                      : `入库 ${qty(stock, unit)}`}
                  </p>
                </li>
              );
            })}
          </ul>
          <Button
            className="mt-2"
            disabled={parts.length === 0 || lines.length >= 50}
            onClick={() => setLines((state) => [...state, newLine()])}
            size="sm"
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" />
            加一行
          </Button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            hint="按各行成交价分摊进成本"
            id={`${id}-ship`}
            inputMode="decimal"
            label="运费（可选）"
            onChange={(value) => update("shippingFee", value)}
            value={form.shippingFee}
          />
          <TextField
            id={`${id}-loc`}
            label="存放位置（可选）"
            maxLength={80}
            onChange={(value) => update("location", value)}
            value={form.location}
          />
          <TextField
            id={`${id}-warranty`}
            label="质保（可选）"
            maxLength={300}
            onChange={(value) => update("warrantyNote", value)}
            value={form.warrantyNote}
          />
          <Field id={`${id}-vehicle`} label="用于车辆（可选）">
            <Select
              id={`${id}-vehicle`}
              onChange={(event) => {
                update("vehicleId", event.target.value);
                update("voucherAttachmentId", "");
              }}
              value={form.vehicleId}
            >
              <option value="">不指定</option>
              {vehicles.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            hint="先在车辆资料里上传订单截图或发票"
            id={`${id}-voucher`}
            label="凭证（可选）"
          >
            <Select
              disabled={!form.vehicleId}
              id={`${id}-voucher`}
              onChange={(event) =>
                update("voucherAttachmentId", event.target.value)
              }
              value={form.voucherAttachmentId}
            >
              <option value="">无</option>
              {vehicleVouchers.map((voucher) => (
                <option key={voucher.id} value={voucher.id}>
                  {voucher.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={2000}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            value={form.notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function PurchasesPage({
  purchases,
  parts,
  vehicles,
  vouchers,
  startNew,
}: {
  purchases: PurchaseDto[];
  parts: PartOptionDto[];
  vehicles: VehicleOptionDto[];
  vouchers: { id: string; vehicleId: string; name: string }[];
  startNew: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(startNew);
  const [voiding, setVoiding] = useState<string | null>(null);
  const totals = useMemo(
    () => purchases.filter((purchase) => purchase.status === "ACTIVE").length,
    [purchases],
  );

  return (
    <div className="mx-auto w-full max-w-5xl">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            零件库存
          </h1>
          <p className="text-muted-foreground mt-2">
            采购记录 {totals}{" "}
            笔有效。保存后不可修改；写错且库存没动过时，超管可以作废后重录。
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden="true" className="size-4" />
          录入采购
        </Button>
      </header>

      <InventoryTabs />

      {purchases.length === 0 ? (
        <p className="border-border text-muted-foreground mt-6 rounded-xl border border-dashed p-8 text-center text-sm">
          还没有采购记录。
        </p>
      ) : (
        <ul className="mt-6 space-y-3">
          {purchases.map((purchase) => (
            <li
              className="border-border bg-surface scroll-mt-24 rounded-xl border p-4 shadow-sm"
              id={purchase.id}
              key={purchase.id}
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-foreground flex flex-wrap items-center gap-2 font-medium">
                    {purchase.purchasedOn} ·{" "}
                    {channelLabel(purchase.channel, purchase.channelName)}
                    {purchase.sellerName ? ` · ${purchase.sellerName}` : ""}
                    <Badge>{PART_CONDITION_LABELS[purchase.condition]}</Badge>
                    {purchase.status === "VOIDED" ? (
                      <Badge tone="danger">已作废</Badge>
                    ) : null}
                  </p>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {[
                      purchase.orderNumber
                        ? `订单 ${purchase.orderNumber}`
                        : null,
                      purchase.paidOn ? `付款 ${purchase.paidOn}` : null,
                      purchase.shippingFee
                        ? `运费 ${yuan(purchase.shippingFee)}`
                        : null,
                      vehicleLabel(purchase.vehicle)
                        ? `用于 ${vehicleLabel(purchase.vehicle)}`
                        : null,
                      purchase.warrantyNote
                        ? `质保 ${purchase.warrantyNote}`
                        : null,
                      `录入 ${purchase.createdByName}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-foreground font-semibold tabular-nums">
                    {yuan(purchase.total)}
                  </p>
                  {purchase.refunded !== "0.00" ? (
                    <p className="text-muted-foreground text-xs">
                      已退款 {yuan(purchase.refunded)}
                    </p>
                  ) : null}
                </div>
              </div>
              <ul className="mt-3 space-y-1 text-sm">
                {purchase.lines.map((line) => (
                  <li
                    className="flex justify-between gap-3"
                    key={line.lineNumber}
                  >
                    <span className="min-w-0">
                      <Link
                        className="text-primary hover:underline"
                        href={`/dashboard/parts/${encodeURIComponent(line.partId)}`}
                      >
                        {line.partName}
                      </Link>{" "}
                      {qty(line.purchaseQuantity, line.purchaseUnit)}
                      {line.purchaseUnit !== line.stockUnit ||
                      line.unitsPerPurchaseUnit !== "1.0000"
                        ? `（= ${qty(line.stockQuantity, line.stockUnit)}）`
                        : ""}
                    </span>
                    <span className="text-muted-foreground shrink-0 tabular-nums">
                      {yuan(line.lineTotal)} · 单位成本{" "}
                      {unitCost(line.unitCost)}
                    </span>
                  </li>
                ))}
              </ul>
              {purchase.productUrl ? (
                <p className="mt-2 text-sm">
                  <ProductLink url={purchase.productUrl} />
                </p>
              ) : null}
              {purchase.shareCode ? (
                <p className="text-muted-foreground mt-1 text-sm break-all">
                  口令：{purchase.shareCode}
                </p>
              ) : null}
              {purchase.voucher ? (
                <p className="mt-1 text-sm">
                  凭证：
                  <a
                    className="text-primary hover:underline"
                    href={`/api/attachments/${encodeURIComponent(purchase.voucher.attachmentId)}`}
                  >
                    {purchase.voucher.name}
                  </a>
                </p>
              ) : null}
              {purchase.notes ? (
                <p className="text-muted-foreground mt-1 text-sm whitespace-pre-wrap">
                  {purchase.notes}
                </p>
              ) : null}
              {purchase.status === "VOIDED" ? (
                <p className="text-danger mt-2 text-xs">
                  作废原因：{purchase.voidReason}
                </p>
              ) : null}
              {purchase.canVoid ? (
                <div className="mt-3">
                  <Button
                    onClick={() => setVoiding(purchase.id)}
                    size="sm"
                    variant="ghost"
                  >
                    作废这笔采购
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {creating ? (
        <PurchaseDialog
          onOpenChange={(open) => {
            setCreating(open);
            if (!open && startNew) router.replace("/dashboard/parts/purchases");
          }}
          open={creating}
          parts={parts}
          vehicles={vehicles}
          vouchers={vouchers}
        />
      ) : null}
      {voiding ? (
        <ReasonDialog
          description="只有这笔采购入库的数量都还在（没有领用、退货、调整）时才能作废；会记一笔作废流水，原记录保留。"
          onOpenChange={(open) => {
            if (!open) setVoiding(null);
          }}
          open
          submitLabel="作废"
          success="采购已作废"
          title="作废采购"
          url={`/api/admin/part-purchases/${encodeURIComponent(voiding)}/void`}
        />
      ) : null}
    </div>
  );
}
