"use client";

import { useId, useState } from "react";
import { AlertTriangle, ImageIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  Badge,
  CheckboxField,
  Field,
  TextField,
  sendJsonRequest,
} from "@/components/forms/form-controls";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import {
  AI_DRAFT_KIND_LABELS,
  AI_DRAFT_STATUS_LABELS,
  draftTargetHref,
  type AiDraftDetailDto,
  type EnergySuggestion,
  type ExpenseSuggestion,
  type PurchaseSuggestion,
  type WorkOrderSuggestion,
} from "@/lib/ai-draft-types";
import {
  businessDateTimeLocalToIso,
  formatBusinessDateTime,
} from "@/lib/business-time";
import {
  PART_CONDITION_LABELS,
  PART_CONDITIONS,
  PURCHASE_CHANNEL_LABELS,
  PURCHASE_CHANNELS,
  type PartConditionName,
  type PartOptionDto,
  type PurchaseChannelName,
} from "@/lib/inventory-types";

const EXPENSE_LABELS = {
  INSURANCE: "保险",
  PARKING: "停车",
  TOLL: "通行费",
  CAR_WASH: "洗车美容",
  INSPECTION: "年检",
  TAX_FEE: "税费",
  FINE: "罚款",
  ACCESSORY: "用品",
  OTHER: "其他",
} as const;

const s = (value: string | null | undefined) => value ?? "";
const orNull = (value: string) => (value.trim() === "" ? null : value.trim());
const intOrNull = (value: string) =>
  value.trim() === "" ? null : Number.parseInt(value, 10);
function isoOrNull(value: string): string | null {
  if (!value) return null;
  try {
    return businessDateTimeLocalToIso(value);
  } catch {
    return value;
  }
}

function EnergyForm({
  initial,
  id,
  onSubmit,
  footer,
}: {
  initial: EnergySuggestion;
  id: string;
  onSubmit: (data: unknown) => void;
  footer: React.ReactNode;
}) {
  const [f, setF] = useState({
    type: initial.type ?? "FUEL",
    occurredAt: s(initial.occurredAt),
    odometerKm: s(initial.odometerKm),
    quantity: s(initial.quantity),
    totalCost: s(initial.totalCost),
    fuelGrade: s(initial.fuelGrade),
    isFullTank:
      initial.isFullTank === null ? "" : initial.isFullTank ? "true" : "false",
    stationName: s(initial.stationName),
    locationName: s(initial.locationName),
    chargingSite: s(initial.chargingSite),
    chargingMode: s(initial.chargingMode),
    startSoc: s(initial.startSoc),
    endSoc: s(initial.endSoc),
    durationMinutes: s(initial.durationMinutes),
    costKind: "ACTUAL",
    notes: s(initial.notes),
  });
  const set = (key: keyof typeof f) => (value: string) =>
    setF((current) => ({ ...current, [key]: value }));

  const build = (): unknown => {
    const common = {
      type: f.type,
      occurredAt: isoOrNull(f.occurredAt),
      odometerKm: orNull(f.odometerKm),
      quantity: orNull(f.quantity),
      totalCost: f.totalCost.trim(),
      stationName: orNull(f.stationName),
      locationName: orNull(f.locationName),
      notes: orNull(f.notes),
    };
    return f.type === "FUEL"
      ? {
          ...common,
          fuelGrade: orNull(f.fuelGrade),
          isFullTank: f.isFullTank === "" ? null : f.isFullTank === "true",
        }
      : {
          ...common,
          chargingMode: orNull(f.chargingMode),
          startSoc: intOrNull(f.startSoc),
          endSoc: intOrNull(f.endSoc),
          durationMinutes: intOrNull(f.durationMinutes),
          costKind: f.costKind,
          chargingSite: orNull(f.chargingSite),
        };
  };

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(build());
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-type`} label="类型">
          <Select
            id={`${id}-type`}
            onChange={(event) => set("type")(event.target.value)}
            value={f.type}
          >
            <option value="FUEL">加油</option>
            <option value="CHARGING">充电</option>
          </Select>
        </Field>
        <TextField
          id={`${id}-at`}
          label="发生时间"
          onChange={set("occurredAt")}
          type="datetime-local"
          value={f.occurredAt}
        />
        <TextField
          id={`${id}-km`}
          inputMode="decimal"
          label="里程（km）"
          onChange={set("odometerKm")}
          value={f.odometerKm}
        />
        <TextField
          id={`${id}-qty`}
          inputMode="decimal"
          label={f.type === "FUEL" ? "加油量（L）" : "充电量（kWh）"}
          onChange={set("quantity")}
          value={f.quantity}
        />
        <TextField
          id={`${id}-cost`}
          inputMode="decimal"
          label="总费用（元）"
          onChange={set("totalCost")}
          value={f.totalCost}
        />
        <TextField
          id={`${id}-station`}
          label="站点"
          onChange={set("stationName")}
          value={f.stationName}
        />
        {f.type === "FUEL" ? (
          <>
            <TextField
              id={`${id}-grade`}
              label="油品标号"
              onChange={set("fuelGrade")}
              value={f.fuelGrade}
            />
            <Field id={`${id}-full`} label="是否加满">
              <Select
                id={`${id}-full`}
                onChange={(event) => set("isFullTank")(event.target.value)}
                value={f.isFullTank}
              >
                <option value="">未填写</option>
                <option value="true">加满</option>
                <option value="false">未加满</option>
              </Select>
            </Field>
          </>
        ) : (
          <>
            <Field id={`${id}-site`} label="充电地点类型">
              <Select
                id={`${id}-site`}
                onChange={(event) => set("chargingSite")(event.target.value)}
                value={f.chargingSite}
              >
                <option value="">未填写</option>
                <option value="HOME">家里</option>
                <option value="PUBLIC">公共充电站</option>
                <option value="WORKPLACE">单位</option>
                <option value="OTHER">其他</option>
              </Select>
            </Field>
            <Field id={`${id}-kind`} label="费用来源">
              <Select
                id={`${id}-kind`}
                onChange={(event) => set("costKind")(event.target.value)}
                value={f.costKind}
              >
                <option value="ACTUAL">实际支付</option>
                <option value="ESTIMATED">估算</option>
              </Select>
            </Field>
            <TextField
              id={`${id}-soc1`}
              inputMode="numeric"
              label="起始电量（%）"
              onChange={set("startSoc")}
              value={f.startSoc}
            />
            <TextField
              id={`${id}-soc2`}
              inputMode="numeric"
              label="结束电量（%）"
              onChange={set("endSoc")}
              value={f.endSoc}
            />
            <TextField
              id={`${id}-dur`}
              inputMode="numeric"
              label="充电时长（分钟）"
              onChange={set("durationMinutes")}
              value={f.durationMinutes}
            />
          </>
        )}
        <TextField
          id={`${id}-notes`}
          label="备注"
          onChange={set("notes")}
          value={f.notes}
        />
      </div>
      {footer}
    </form>
  );
}

function ExpenseForm({
  initial,
  id,
  imageId,
  onSubmit,
  footer,
}: {
  initial: ExpenseSuggestion;
  id: string;
  imageId: string | null;
  onSubmit: (data: unknown) => void;
  footer: React.ReactNode;
}) {
  const [f, setF] = useState({
    category: initial.category ?? "OTHER",
    title: s(initial.title),
    amount: s(initial.amount),
    occurredOn: s(initial.occurredOn),
    paidOn: s(initial.paidOn),
    coverageStart: s(initial.coverageStart),
    coverageEnd: s(initial.coverageEnd),
    payee: s(initial.payee),
    notes: s(initial.notes),
  });
  const [useImage, setUseImage] = useState(imageId !== null);
  const set = (key: keyof typeof f) => (value: string) =>
    setF((current) => ({ ...current, [key]: value }));

  const build = (): unknown => ({
    fields: {
      category: f.category,
      title: f.title,
      amount: orNull(f.amount),
      paidOn: orNull(f.paidOn),
      occurredOn: f.occurredOn,
      coverageStart: orNull(f.coverageStart),
      coverageEnd: orNull(f.coverageEnd),
      payee: orNull(f.payee),
      attachmentId: useImage ? imageId : null,
      notes: orNull(f.notes),
    },
  });

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(build());
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${id}-cat`} label="类别">
          <Select
            id={`${id}-cat`}
            onChange={(event) => set("category")(event.target.value)}
            value={f.category}
          >
            {Object.entries(EXPENSE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <TextField
          id={`${id}-title`}
          label="名称"
          onChange={set("title")}
          value={f.title}
        />
        <TextField
          id={`${id}-amount`}
          inputMode="decimal"
          label="金额（元，不知道可留空）"
          onChange={set("amount")}
          value={f.amount}
        />
        <TextField
          id={`${id}-on`}
          label="发生日期"
          onChange={set("occurredOn")}
          type="date"
          value={f.occurredOn}
        />
        <TextField
          id={`${id}-paid`}
          label="付款日期"
          onChange={set("paidOn")}
          type="date"
          value={f.paidOn}
        />
        <TextField
          id={`${id}-payee`}
          label="收款方"
          onChange={set("payee")}
          value={f.payee}
        />
        <TextField
          id={`${id}-cs`}
          label="覆盖开始"
          onChange={set("coverageStart")}
          type="date"
          value={f.coverageStart}
        />
        <TextField
          id={`${id}-ce`}
          label="覆盖结束"
          onChange={set("coverageEnd")}
          type="date"
          value={f.coverageEnd}
        />
        <TextField
          id={`${id}-notes`}
          label="备注"
          onChange={set("notes")}
          value={f.notes}
        />
        {imageId ? (
          <div className="sm:col-span-2">
            <CheckboxField
              checked={useImage}
              label="把这张图片作为凭证"
              onChange={setUseImage}
            />
          </div>
        ) : null}
      </div>
      {footer}
    </form>
  );
}

function rankParts(options: PartOptionDto[], name: string, number: string) {
  const n = name.toLowerCase();
  const k = number.toLowerCase();
  const score = (part: PartOptionDto) =>
    (k && part.oemNumber?.toLowerCase() === k ? 4 : 0) +
    (n && part.name.toLowerCase().includes(n) ? 2 : 0) +
    (n && n.includes(part.name.toLowerCase()) ? 1 : 0);
  return [...options].sort((a, b) => score(b) - score(a));
}

function PurchaseForm({
  initial,
  id,
  vehicleId,
  imageId,
  parts,
  onSubmit,
  footer,
}: {
  initial: PurchaseSuggestion;
  id: string;
  vehicleId: string;
  imageId: string | null;
  parts: PartOptionDto[];
  onSubmit: (data: unknown) => void;
  footer: React.ReactNode;
}) {
  const [f, setF] = useState({
    purchasedOn: s(initial.purchasedOn),
    channel: (initial.channel ?? "OTHER") as PurchaseChannelName,
    channelName: s(initial.channelName),
    orderNumber: s(initial.orderNumber),
    sellerName: s(initial.sellerName),
    shippingFee: s(initial.shippingFee),
    condition: "NEW" as PartConditionName,
    notes: "",
  });
  const [onVehicle, setOnVehicle] = useState(true);
  const [useImage, setUseImage] = useState(imageId !== null);
  const [lineError, setLineError] = useState<string | null>(null);
  const [lines, setLines] = useState(
    initial.lines.map((line) => ({
      partId: "",
      name: s(line.name),
      partNumber: s(line.partNumber),
      quantity: s(line.quantity) || "1",
      unit: s(line.unit),
      lineTotal: s(line.lineTotal),
    })),
  );
  const set = (key: keyof typeof f) => (value: string) =>
    setF((current) => ({ ...current, [key]: value }));
  const setLine =
    (index: number, key: keyof (typeof lines)[number]) => (value: string) =>
      setLines((current) =>
        current.map((line, at) =>
          at === index ? { ...line, [key]: value } : line,
        ),
      );

  const build = (): unknown => ({
    channel: f.channel,
    channelName: orNull(f.channelName),
    orderNumber: orNull(f.orderNumber),
    productUrl: null,
    shareCode: null,
    sellerName: orNull(f.sellerName),
    purchasedOn: f.purchasedOn,
    paidOn: null,
    shippingFee: orNull(f.shippingFee),
    condition: f.condition,
    warrantyNote: null,
    notes: orNull(f.notes),
    location: null,
    vehicleId: onVehicle ? vehicleId : null,
    voucherAttachmentId: onVehicle && useImage ? imageId : null,
    lines: lines.map((line) => ({
      partId: line.partId,
      purchaseQuantity: line.quantity,
      purchaseUnit:
        line.unit ||
        parts.find((part) => part.id === line.partId)?.stockUnit ||
        "个",
      lineTotal: line.lineTotal,
    })),
  });

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        const missing = lines.findIndex((line) => !line.partId);
        if (lines.length === 0) {
          setLineError("至少要有一行明细");
          return;
        }
        if (missing >= 0) {
          setLineError(`第 ${missing + 1} 行还没有选择零件`);
          return;
        }
        setLineError(null);
        onSubmit(build());
      }}
    >
      {lineError ? <InlineAlert message={lineError} variant="error" /> : null}
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-on`}
            label="购买日期"
            onChange={set("purchasedOn")}
            type="date"
            value={f.purchasedOn}
          />
          <Field id={`${id}-ch`} label="渠道">
            <Select
              id={`${id}-ch`}
              onChange={(event) => set("channel")(event.target.value)}
              value={f.channel}
            >
              {PURCHASE_CHANNELS.map((channel) => (
                <option key={channel} value={channel}>
                  {PURCHASE_CHANNEL_LABELS[channel]}
                </option>
              ))}
            </Select>
          </Field>
          <TextField
            id={`${id}-cn`}
            label="店铺 / 渠道名"
            onChange={set("channelName")}
            value={f.channelName}
          />
          <TextField
            id={`${id}-seller`}
            label="卖家"
            onChange={set("sellerName")}
            value={f.sellerName}
          />
          <TextField
            id={`${id}-order`}
            label="订单号"
            onChange={set("orderNumber")}
            value={f.orderNumber}
          />
          <TextField
            id={`${id}-ship`}
            inputMode="decimal"
            label="运费（元）"
            onChange={set("shippingFee")}
            value={f.shippingFee}
          />
          <Field id={`${id}-cond`} label="成色">
            <Select
              id={`${id}-cond`}
              onChange={(event) => set("condition")(event.target.value)}
              value={f.condition}
            >
              {PART_CONDITIONS.map((condition) => (
                <option key={condition} value={condition}>
                  {PART_CONDITION_LABELS[condition]}
                </option>
              ))}
            </Select>
          </Field>
          <TextField
            id={`${id}-notes`}
            label="备注"
            onChange={set("notes")}
            value={f.notes}
          />
        </div>
        <div className="space-y-2">
          <CheckboxField
            checked={onVehicle}
            description="不勾选则记为家庭公共采购"
            label="记在这辆车上"
            onChange={setOnVehicle}
          />
          {imageId && onVehicle ? (
            <CheckboxField
              checked={useImage}
              label="把这张图片作为凭证"
              onChange={setUseImage}
            />
          ) : null}
        </div>
        <div>
          <h3 className="text-foreground text-sm font-medium">明细</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            每一行都要从零件目录里选择对应的零件（AI
            只给出名称，不会自动匹配）。目录里没有的，请先到
            <Link
              className="text-primary mx-1 hover:underline"
              href="/dashboard/parts"
            >
              零件库存
            </Link>
            新建零件。
          </p>
          <ul className="mt-3 space-y-4">
            {lines.map((line, index) => (
              <li className="border-border rounded-lg border p-3" key={index}>
                <p className="text-foreground text-sm">
                  识别到：{line.name || "（无名称）"}
                  {line.partNumber ? `（${line.partNumber}）` : ""}
                </p>
                <div className="mt-3 grid gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-4">
                    <Field id={`${id}-p${index}`} label="零件">
                      <Select
                        id={`${id}-p${index}`}
                        onChange={(event) =>
                          setLine(index, "partId")(event.target.value)
                        }
                        value={line.partId}
                      >
                        <option value="">请选择</option>
                        {rankParts(parts, line.name, line.partNumber).map(
                          (part) => (
                            <option key={part.id} value={part.id}>
                              {part.name}
                              {part.oemNumber ? `（${part.oemNumber}）` : ""}
                            </option>
                          ),
                        )}
                      </Select>
                    </Field>
                  </div>
                  <TextField
                    id={`${id}-q${index}`}
                    inputMode="decimal"
                    label="数量"
                    onChange={setLine(index, "quantity")}
                    value={line.quantity}
                  />
                  <TextField
                    id={`${id}-u${index}`}
                    label="单位"
                    onChange={setLine(index, "unit")}
                    value={line.unit}
                  />
                  <TextField
                    id={`${id}-t${index}`}
                    inputMode="decimal"
                    label="成交价（元）"
                    onChange={setLine(index, "lineTotal")}
                    value={line.lineTotal}
                  />
                  <div className="flex items-end">
                    <Button
                      onClick={() =>
                        setLines((current) =>
                          current.filter((_, at) => at !== index),
                        )
                      }
                      type="button"
                      variant="ghost"
                    >
                      删除这一行
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {footer}
    </form>
  );
}

function WorkOrderForm({
  initial,
  id,
  imageId,
  onSubmit,
  footer,
}: {
  initial: WorkOrderSuggestion;
  id: string;
  imageId: string | null;
  onSubmit: (data: unknown) => void;
  footer: React.ReactNode;
}) {
  const [f, setF] = useState({
    type: initial.type ?? "MAINTENANCE",
    occurredAt: s(initial.occurredAt),
    odometerKm: s(initial.odometerKm),
    title: s(initial.title),
    providerName: s(initial.providerName),
    locationName: s(initial.locationName),
    orderNumber: s(initial.orderNumber),
    laborHours: s(initial.laborHours),
    laborCost: s(initial.laborCost),
    totalCost: s(initial.totalCost),
    description: s(initial.description),
  });
  const set = (key: keyof typeof f) => (value: string) =>
    setF((current) => ({ ...current, [key]: value }));

  const build = (): unknown => ({
    type: f.type,
    occurredAt: isoOrNull(f.occurredAt),
    odometerKm: orNull(f.odometerKm),
    title: f.title,
    totalCost: orNull(f.totalCost),
    providerName: orNull(f.providerName),
    locationName: orNull(f.locationName),
    description: orNull(f.description),
    notes: null,
    orderNumber: orNull(f.orderNumber),
    laborHours: orNull(f.laborHours),
    laborCost: orNull(f.laborCost),
    items: initial.items.map((item) => ({
      category: item.category ?? "PART",
      name: item.name ?? "",
      quantity: item.quantity ?? "1",
      unit: item.unit ?? "个",
      totalCost: item.totalCost,
      source: "SERVICE_PROVIDER",
      brand: item.brand,
      modelNumber: null,
      partNumber: item.partNumber,
      supplierName: null,
      purchaseUrl: null,
      notes: null,
    })),
    stock: [],
    upkeep: [],
    attachmentIds: imageId ? [imageId] : [],
    coverage: [],
  });

  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(build());
      }}
    >
      <div className="space-y-5">
        <p className="text-muted-foreground text-sm">
          确认后会生成一份维修工单草稿并打开工单编辑页。项目明细、库存领用、保养完成和费用承担都在编辑页里核对后再提交。
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={`${id}-type`} label="类型">
            <Select
              id={`${id}-type`}
              onChange={(event) => set("type")(event.target.value)}
              value={f.type}
            >
              <option value="MAINTENANCE">保养</option>
              <option value="REPAIR">维修</option>
            </Select>
          </Field>
          <TextField
            id={`${id}-title`}
            label="标题"
            onChange={set("title")}
            value={f.title}
          />
          <TextField
            id={`${id}-at`}
            label="维修时间"
            onChange={set("occurredAt")}
            type="datetime-local"
            value={f.occurredAt}
          />
          <TextField
            id={`${id}-km`}
            inputMode="decimal"
            label="里程（km）"
            onChange={set("odometerKm")}
            value={f.odometerKm}
          />
          <TextField
            id={`${id}-prov`}
            label="维修机构"
            onChange={set("providerName")}
            value={f.providerName}
          />
          <TextField
            id={`${id}-order`}
            label="工单号"
            onChange={set("orderNumber")}
            value={f.orderNumber}
          />
          <TextField
            id={`${id}-lh`}
            inputMode="decimal"
            label="工时"
            onChange={set("laborHours")}
            value={f.laborHours}
          />
          <TextField
            id={`${id}-lc`}
            inputMode="decimal"
            label="工时费（元）"
            onChange={set("laborCost")}
            value={f.laborCost}
          />
          <TextField
            id={`${id}-total`}
            inputMode="decimal"
            label="实付总额（元）"
            onChange={set("totalCost")}
            value={f.totalCost}
          />
          <TextField
            id={`${id}-desc`}
            label="描述"
            onChange={set("description")}
            value={f.description}
          />
        </div>
        <div>
          <h3 className="text-foreground text-sm font-medium">
            识别到的项目（{initial.items.length}）
          </h3>
          <ul className="text-muted-foreground mt-2 space-y-1 text-sm">
            {initial.items.map((item, index) => (
              <li key={index}>
                {item.name}
                {item.quantity ? ` × ${item.quantity}${item.unit ?? ""}` : ""}
                {item.totalCost ? `，¥${item.totalCost}` : "，金额未识别"}
                {item.partNumber ? `（${item.partNumber}）` : ""}
              </li>
            ))}
          </ul>
        </div>
      </div>
      {footer}
    </form>
  );
}

export function AiDraftReview({ draft }: { draft: AiDraftDetailDto }) {
  const id = useId();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const imageId = draft.attachment?.id ?? null;
  const footer = (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      {!draft.canRetryConfirm ? (
        <Button
          disabled={isPending}
          onClick={() => setDiscardOpen(true)}
          type="button"
          variant="outline"
        >
          放弃草稿
        </Button>
      ) : null}
      <Button disabled={isPending} type="submit">
        {isPending
          ? "正在保存…"
          : draft.kind === "WORK_ORDER"
            ? "确认并打开工单"
            : "确认并保存"}
      </Button>
    </div>
  );

  async function confirm(data: unknown) {
    if (isPending) return;
    setError(null);
    setIsPending(true);
    const response = await sendJsonRequest<{
      targetType: string;
      targetId: string;
      vehicleId: string;
    }>(
      `/api/ai-drafts/${encodeURIComponent(draft.id)}/confirm`,
      "POST",
      { data, retry: draft.canRetryConfirm },
      "暂时无法确认，请稍后重试",
    );
    setIsPending(false);
    if (!response.ok) {
      setError(response.message);
      return;
    }
    const href = draftTargetHref(
      response.data.vehicleId,
      response.data.targetType,
      response.data.targetId,
    );
    router.push(href ?? "/dashboard/ai/drafts");
    router.refresh();
  }

  async function discard() {
    setIsPending(true);
    const response = await sendJsonRequest(
      `/api/ai-drafts/${encodeURIComponent(draft.id)}/discard`,
      "POST",
      {},
      "暂时无法放弃草稿，请稍后重试",
    );
    setIsPending(false);
    setDiscardOpen(false);
    if (!response.ok) {
      setError(response.message);
      return;
    }
    router.refresh();
  }

  return (
    <div className="mx-auto w-full max-w-3xl">
      <Link
        className="text-muted-foreground hover:text-primary text-sm"
        href="/dashboard/ai/drafts"
      >
        ← AI 草稿
      </Link>
      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-foreground text-2xl font-semibold tracking-tight">
            {AI_DRAFT_KIND_LABELS[draft.kind]}草稿
          </h1>
          <Badge tone={draft.status === "CONFIRMED" ? "success" : "primary"}>
            {AI_DRAFT_STATUS_LABELS[draft.status]}
          </Badge>
        </div>
        <p className="text-muted-foreground mt-2 text-sm">
          {draft.vehicleName} · {draft.source === "IMAGE" ? "图片识别" : "文字"}{" "}
          · {draft.modelLabel}（{draft.providerName}）·{" "}
          {formatBusinessDateTime(draft.createdAt)} · {draft.createdByName}
          {draft.redactedCount > 0 ? ` · 已遮蔽 ${draft.redactedCount} 处` : ""}
        </p>
        {draft.attachment ? (
          <a
            className="text-primary mt-2 inline-flex items-center gap-1.5 text-sm hover:underline"
            href={`/api/attachments/${encodeURIComponent(draft.attachment.id)}`}
            rel="noreferrer"
            target="_blank"
          >
            <ImageIcon aria-hidden="true" className="size-4" />
            查看原图：{draft.attachment.name}
          </a>
        ) : null}
      </header>

      {draft.warnings.length > 0 ? (
        <section className="border-border bg-surface-soft mt-6 rounded-xl border p-4">
          <h2 className="text-foreground flex items-center gap-2 text-sm font-medium">
            <AlertTriangle aria-hidden="true" className="text-danger size-4" />
            请重点核对
          </h2>
          <ul className="text-foreground mt-2 list-disc space-y-1 pl-5 text-sm">
            {draft.warnings.map((warning, index) => (
              <li key={index}>{warning}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {draft.status === "CONFIRMED" ? (
        <p className="border-border bg-surface mt-6 rounded-xl border p-5 text-sm">
          已由 {draft.confirmedByName} 于{" "}
          {draft.confirmedAt ? formatBusinessDateTime(draft.confirmedAt) : ""}
          确认。
          {draft.targetHref ? (
            <Link
              className="text-primary ml-2 hover:underline"
              href={draft.targetHref}
            >
              查看写入的记录
            </Link>
          ) : null}
        </p>
      ) : draft.status === "DISCARDED" ? (
        <p className="border-border bg-surface text-muted-foreground mt-6 rounded-xl border p-5 text-sm">
          这份草稿已放弃。
        </p>
      ) : !draft.canAct ? (
        <p className="border-border bg-surface text-muted-foreground mt-6 rounded-xl border p-5 text-sm">
          这份草稿正在确认中。如果上次确认被中断，请先到记录列表核对是否已经写入；10
          分钟后可以重新确认。
        </p>
      ) : (
        <div className="border-border bg-surface mt-6 space-y-5 rounded-xl border p-5 shadow-sm sm:p-7">
          <p className="text-muted-foreground text-sm">
            以下内容由 AI
            识别，可能有错。请逐项核对、修改后再确认；确认时按手工录入同样的规则检查。
          </p>
          {draft.canRetryConfirm ? (
            <p className="text-danger text-sm">
              上次确认没有完成。请先到记录列表核对是否已经写入，避免重复。
            </p>
          ) : null}
          {error ? <InlineAlert message={error} variant="error" /> : null}
          {draft.suggestion.kind === "ENERGY_RECORD" ? (
            <EnergyForm
              id={id}
              initial={draft.suggestion.fields}
              footer={footer}
              onSubmit={(data) => void confirm(data)}
            />
          ) : draft.suggestion.kind === "VEHICLE_EXPENSE" ? (
            <ExpenseForm
              id={id}
              imageId={imageId}
              initial={draft.suggestion.fields}
              footer={footer}
              onSubmit={(data) => void confirm(data)}
            />
          ) : draft.suggestion.kind === "PART_PURCHASE" ? (
            <PurchaseForm
              id={id}
              imageId={imageId}
              initial={draft.suggestion.fields}
              parts={draft.partOptions}
              footer={footer}
              onSubmit={(data) => void confirm(data)}
              vehicleId={draft.vehicleId}
            />
          ) : (
            <WorkOrderForm
              id={id}
              imageId={imageId}
              initial={draft.suggestion.fields}
              footer={footer}
              onSubmit={(data) => void confirm(data)}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        confirmLabel="放弃"
        description="放弃后不能再确认这份草稿。"
        isPending={isPending}
        onConfirm={() => void discard()}
        onOpenChange={setDiscardOpen}
        open={discardOpen}
        title="放弃这份草稿？"
        variant="danger"
      />
    </div>
  );
}
