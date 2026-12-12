"use client";

import { useId, useState, type FormEvent } from "react";

import {
  CheckboxField,
  Field,
  TextField,
  toIntegerOrNull,
} from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { sendJsonRequest } from "@/components/forms/form-controls";
import {
  DEFAULT_REMINDER_DAYS,
  DEFAULT_REMINDER_KM,
} from "@/lib/maintenance-reminders";
import {
  MAINTENANCE_ACTION_LABELS,
  MAINTENANCE_ACTIONS,
  MAINTENANCE_DATE_PRECISION_LABELS,
  MAINTENANCE_DATE_PRECISIONS,
  MAINTENANCE_EVENT_KIND_LABELS,
  MAINTENANCE_RULE_CATEGORIES,
  MAINTENANCE_RULE_CATEGORY_LABELS,
  MAINTENANCE_RULE_KIND_LABELS,
  MAINTENANCE_RULE_KINDS,
  type ImportPreviewDto,
  type MaintenanceActionName,
  type MaintenanceDatePrecisionName,
  type MaintenanceEventDto,
  type MaintenanceEventKindName,
  type MaintenancePageDto,
  type MaintenanceRuleCategoryName,
  type MaintenanceRuleDto,
  type MaintenanceRuleKindName,
} from "@/lib/maintenance-types";

const vehicleUrl = (vehicleId: string, path: string) =>
  `/api/vehicles/${encodeURIComponent(vehicleId)}/${path}`;
const adminVehicleUrl = (vehicleId: string, path: string) =>
  `/api/admin/vehicles/${encodeURIComponent(vehicleId)}/${path}`;

type Draft = MaintenancePageDto["confirmedDrafts"][number];

/** Which kinds of completed work a rule accepts (mirrors the server). */
export function allowedEventKinds(
  rule: MaintenanceRuleDto["current"],
): MaintenanceEventKindName[] {
  const kinds = new Set<MaintenanceEventKindName>(["REPLACE"]);
  kinds.add(rule.action);
  if (rule.kind !== "CONDITION") kinds.add("BASELINE");
  return (
    ["REPLACE", "INSPECT", "TOP_UP", "OTHER", "BASELINE"] as const
  ).filter((kind) => kinds.has(kind));
}

export function RuleDialog({
  vehicleId,
  rule,
  draft,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  /** Editing an existing rule creates a new version. */
  rule: MaintenanceRuleDto | null;
  /** Creating from a confirmed knowledge-base draft. */
  draft: Draft | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const current = rule?.current;
  const draftAction =
    draft && (MAINTENANCE_ACTIONS as readonly string[]).includes(draft.action)
      ? (draft.action as MaintenanceActionName)
      : "OTHER";
  const [form, setForm] = useState({
    itemName: current?.itemName ?? draft?.itemName ?? "",
    action: current?.action ?? (draft ? draftAction : "REPLACE"),
    kind:
      current?.kind ??
      (draft &&
      draft.condition &&
      draft.intervalKm === null &&
      draft.intervalMonths === null
        ? "CONDITION"
        : "INTERVAL"),
    category: current?.category ?? (draft ? "MANUFACTURER" : "CUSTOM"),
    firstIntervalKm:
      (current?.firstIntervalKm ?? draft?.firstIntervalKm)?.toString() ?? "",
    firstIntervalMonths:
      (
        current?.firstIntervalMonths ?? draft?.firstIntervalMonths
      )?.toString() ?? "",
    intervalKm: (current?.intervalKm ?? draft?.intervalKm)?.toString() ?? "",
    intervalMonths:
      (current?.intervalMonths ?? draft?.intervalMonths)?.toString() ?? "",
    condition: current?.condition ?? draft?.condition ?? "",
    notes: current?.notes ?? draft?.notes ?? "",
    reminderDays: current?.reminderDays ?? DEFAULT_REMINDER_DAYS,
    reminderKm: current?.reminderKm ?? DEFAULT_REMINDER_KM,
    isActive: current?.isActive ?? true,
    changeReason: "",
  } as {
    itemName: string;
    action: MaintenanceActionName;
    kind: MaintenanceRuleKindName;
    category: MaintenanceRuleCategoryName;
    firstIntervalKm: string;
    firstIntervalMonths: string;
    intervalKm: string;
    intervalMonths: string;
    condition: string;
    notes: string;
    reminderDays: string;
    reminderKm: string;
    isActive: boolean;
    changeReason: string;
  });
  const update = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => setForm((state) => ({ ...state, [key]: value }));
  const formId = `${id}-rule`;
  const hasIntervals = form.kind !== "CONDITION";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = {
      itemName: form.itemName,
      action: form.action,
      kind: form.kind,
      category: form.category,
      firstIntervalKm:
        form.kind === "INTERVAL" ? toIntegerOrNull(form.firstIntervalKm) : null,
      firstIntervalMonths:
        form.kind === "INTERVAL"
          ? toIntegerOrNull(form.firstIntervalMonths)
          : null,
      intervalKm: hasIntervals ? toIntegerOrNull(form.intervalKm) : null,
      intervalMonths: hasIntervals
        ? toIntegerOrNull(form.intervalMonths)
        : null,
      condition: form.condition || null,
      notes: form.notes || null,
      reminderDays: form.reminderDays,
      reminderKm: form.reminderKm,
    };
    const close = () => onOpenChange(false);

    if (rule) {
      void submit(
        `/api/admin/maintenance-rules/${encodeURIComponent(rule.id)}`,
        "PATCH",
        { fields, isActive: form.isActive, changeReason: form.changeReason },
        "规则已保存为新版本",
        close,
      );
    } else {
      void submit(
        adminVehicleUrl(vehicleId, "maintenance-rules"),
        "POST",
        { fields, ruleDraftId: draft?.id ?? null },
        "规则已创建",
        close,
      );
    }
  }

  return (
    <Dialog
      className="max-w-xl"
      description={
        rule
          ? "修改会保存为新版本，旧版本保留；计划会立即按新版本重新计算。"
          : draft
            ? "从已确认的资料草稿创建，来源会保留。请核对后保存。"
            : "厂家周期请以可信资料为准；没有依据时请选“自定义”。"
      }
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
      title={rule ? "修改保养规则" : "新建保养规则"}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-item`}
          label="保养项目"
          maxLength={100}
          onChange={(value) => update("itemName", value)}
          required
          value={form.itemName}
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id={`${id}-action`} label="动作">
            <Select
              id={`${id}-action`}
              onChange={(event) =>
                update("action", event.target.value as MaintenanceActionName)
              }
              value={form.action}
            >
              {MAINTENANCE_ACTIONS.map((action) => (
                <option key={action} value={action}>
                  {MAINTENANCE_ACTION_LABELS[action]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-kind`} label="类型">
            <Select
              id={`${id}-kind`}
              onChange={(event) =>
                update("kind", event.target.value as MaintenanceRuleKindName)
              }
              value={form.kind}
            >
              {MAINTENANCE_RULE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {MAINTENANCE_RULE_KIND_LABELS[kind]}
                </option>
              ))}
            </Select>
          </Field>
          <Field id={`${id}-category`} label="来源类别">
            <Select
              id={`${id}-category`}
              onChange={(event) =>
                update(
                  "category",
                  event.target.value as MaintenanceRuleCategoryName,
                )
              }
              value={form.category}
            >
              {MAINTENANCE_RULE_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {MAINTENANCE_RULE_CATEGORY_LABELS[category]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {form.kind === "INTERVAL" ? (
          <div className="grid grid-cols-2 gap-4">
            <TextField
              hint="新车或起算点后的第一次，可留空"
              id={`${id}-fkm`}
              inputMode="numeric"
              label="首次（公里）"
              onChange={(value) => update("firstIntervalKm", value)}
              value={form.firstIntervalKm}
            />
            <TextField
              id={`${id}-fmo`}
              inputMode="numeric"
              label="首次（月）"
              onChange={(value) => update("firstIntervalMonths", value)}
              value={form.firstIntervalMonths}
            />
          </div>
        ) : null}
        {hasIntervals ? (
          <div className="grid grid-cols-2 gap-4">
            <TextField
              hint={
                form.kind === "CBS"
                  ? "仅作参考，以车辆 CBS 显示为准"
                  : "任一先到即到期"
              }
              id={`${id}-km`}
              inputMode="numeric"
              label="每（公里）"
              onChange={(value) => update("intervalKm", value)}
              value={form.intervalKm}
            />
            <TextField
              id={`${id}-mo`}
              inputMode="numeric"
              label="每（月）"
              onChange={(value) => update("intervalMonths", value)}
              value={form.intervalMonths}
            />
          </div>
        ) : null}
        <Field
          id={`${id}-condition`}
          label={form.kind === "CONDITION" ? "检查条件" : "适用条件（可选）"}
        >
          <Textarea
            id={`${id}-condition`}
            maxLength={500}
            onChange={(event) => update("condition", event.target.value)}
            rows={2}
            value={form.condition}
          />
        </Field>
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => update("notes", event.target.value)}
            rows={2}
            value={form.notes}
          />
        </Field>
        {form.kind !== "CONDITION" ? (
          <div className="grid grid-cols-2 gap-4">
            <TextField
              hint="到期前几天提醒，逗号分隔；0 为当天；留空不提醒"
              id={`${id}-rdays`}
              label="提前提醒（天）"
              maxLength={100}
              onChange={(value) => update("reminderDays", value)}
              value={form.reminderDays}
            />
            <TextField
              hint="剩余多少公里时提醒；0 为到达里程"
              id={`${id}-rkm`}
              label="提前提醒（公里）"
              maxLength={100}
              onChange={(value) => update("reminderKm", value)}
              value={form.reminderKm}
            />
          </div>
        ) : null}
        {rule ? (
          <>
            <CheckboxField
              checked={form.isActive}
              description="停用后不再计算计划，也不能再记录；历史保留。"
              label="启用"
              onChange={(value) => update("isActive", value)}
            />
            <TextField
              id={`${id}-reason`}
              label="修改原因"
              maxLength={500}
              onChange={(value) => update("changeReason", value)}
              required
              value={form.changeReason}
            />
          </>
        ) : null}
      </form>
    </Dialog>
  );
}

function DateWithPrecision({
  id,
  precision,
  value,
  onPrecision,
  onValue,
}: {
  id: string;
  precision: MaintenanceDatePrecisionName;
  value: string;
  onPrecision: (value: MaintenanceDatePrecisionName) => void;
  onValue: (value: string) => void;
}) {
  const placeholder = {
    DAY: "",
    MONTH: "例如 2024-05",
    YEAR: "例如 2023",
    UNKNOWN: "",
  }[precision];

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id={`${id}-precision`} label="日期精度">
        <Select
          id={`${id}-precision`}
          onChange={(event) => {
            onPrecision(event.target.value as MaintenanceDatePrecisionName);
            onValue("");
          }}
          value={precision}
        >
          {MAINTENANCE_DATE_PRECISIONS.map((option) => (
            <option key={option} value={option}>
              {MAINTENANCE_DATE_PRECISION_LABELS[option]}
            </option>
          ))}
        </Select>
      </Field>
      {precision === "UNKNOWN" ? null : (
        <TextField
          id={`${id}-date`}
          inputMode={precision === "DAY" ? undefined : "numeric"}
          label="日期"
          onChange={onValue}
          placeholder={placeholder}
          required
          type={precision === "DAY" ? "date" : "text"}
          value={value}
        />
      )}
    </div>
  );
}

export function EventDialog({
  vehicleId,
  rule,
  serviceRecords,
  today,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  rule: MaintenanceRuleDto;
  serviceRecords: MaintenancePageDto["serviceRecords"];
  today: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const kinds = allowedEventKinds(rule.current);
  const [kind, setKind] = useState<MaintenanceEventKindName>(
    kinds.includes(rule.current.action) ? rule.current.action : "REPLACE",
  );
  const [precision, setPrecision] =
    useState<MaintenanceDatePrecisionName>("DAY");
  const [date, setDate] = useState(today);
  const [odometerKm, setOdometerKm] = useState("");
  const [serviceRecordId, setServiceRecordId] = useState("");
  const [notes, setNotes] = useState("");
  const formId = `${id}-event`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      vehicleUrl(vehicleId, "maintenance-events"),
      "POST",
      {
        ruleId: rule.id,
        kind,
        datePrecision: precision,
        performedOn: precision === "UNKNOWN" ? null : date,
        odometerKm: odometerKm || null,
        serviceRecordId: serviceRecordId || null,
        notes: notes || null,
      },
      "保养记录已保存",
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      className="max-w-xl"
      description="补录历史时，不确定的日期可以只填月份或年份，里程可以留空。"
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
      title={`记录：${rule.current.itemName}`}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <Field id={`${id}-kind`} label="做了什么">
          <Select
            id={`${id}-kind`}
            onChange={(event) =>
              setKind(event.target.value as MaintenanceEventKindName)
            }
            value={kind}
          >
            {kinds.map((option) => (
              <option key={option} value={option}>
                {option === "BASELINE"
                  ? "起算点（例如新车交付，从这里开始算）"
                  : MAINTENANCE_EVENT_KIND_LABELS[option]}
              </option>
            ))}
          </Select>
        </Field>
        <DateWithPrecision
          id={id}
          onPrecision={setPrecision}
          onValue={setDate}
          precision={precision}
          value={date}
        />
        <TextField
          hint="当时的里程表读数，不知道可以留空"
          id={`${id}-km`}
          inputMode="decimal"
          label="里程（公里）"
          onChange={setOdometerKm}
          value={odometerKm}
        />
        {serviceRecords.length > 0 ? (
          <Field id={`${id}-record`} label="关联维修记录（可选）">
            <Select
              id={`${id}-record`}
              onChange={(event) => setServiceRecordId(event.target.value)}
              value={serviceRecordId}
            >
              <option value="">不关联</option>
              {serviceRecords.map((record) => (
                <option key={record.id} value={record.id}>
                  {record.occurredOn} · {record.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            value={notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}

export function CorrectEventDialog({
  rule,
  event: target,
  open,
  onOpenChange,
}: {
  rule: MaintenanceRuleDto;
  event: MaintenanceEventDto;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const current = target.current;
  const kinds = allowedEventKinds(rule.current);
  const initialDate =
    current.performedOn === null
      ? ""
      : current.datePrecision === "MONTH"
        ? current.performedOn.slice(0, 7)
        : current.datePrecision === "YEAR"
          ? current.performedOn.slice(0, 4)
          : current.performedOn;
  const [kind, setKind] = useState<MaintenanceEventKindName>(current.kind);
  const [precision, setPrecision] = useState<MaintenanceDatePrecisionName>(
    current.datePrecision,
  );
  const [date, setDate] = useState(initialDate);
  const [odometerKm, setOdometerKm] = useState(current.odometerKm ?? "");
  const [notes, setNotes] = useState(current.notes ?? "");
  const [isVoided, setIsVoided] = useState(current.isVoided);
  const [reason, setReason] = useState("");
  const formId = `${id}-correct`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      `/api/admin/maintenance-events/${encodeURIComponent(target.id)}`,
      "PATCH",
      {
        kind,
        datePrecision: precision,
        performedOn: precision === "UNKNOWN" ? null : date,
        odometerKm: odometerKm || null,
        notes: notes || null,
        isVoided,
        correctionReason: reason,
      },
      "更正已保存",
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      className="max-w-xl"
      description="更正会保存为新版本，旧版本保留；计划会立即重新计算。"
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
      title="更正保养记录"
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <Field id={`${id}-kind`} label="做了什么">
          <Select
            id={`${id}-kind`}
            onChange={(event) =>
              setKind(event.target.value as MaintenanceEventKindName)
            }
            value={kind}
          >
            {[...new Set([...kinds, current.kind])].map((option) => (
              <option key={option} value={option}>
                {MAINTENANCE_EVENT_KIND_LABELS[option]}
              </option>
            ))}
          </Select>
        </Field>
        <DateWithPrecision
          id={id}
          onPrecision={setPrecision}
          onValue={setDate}
          precision={precision}
          value={date}
        />
        <TextField
          id={`${id}-km`}
          inputMode="decimal"
          label="里程（公里）"
          onChange={setOdometerKm}
          value={odometerKm}
        />
        <Field id={`${id}-notes`} label="备注">
          <Textarea
            id={`${id}-notes`}
            maxLength={1000}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            value={notes}
          />
        </Field>
        <CheckboxField
          checked={isVoided}
          description="作废后不参与计算，记录和历史保留。"
          label="作废这条记录"
          onChange={setIsVoided}
        />
        <TextField
          id={`${id}-reason`}
          label="更正原因"
          maxLength={500}
          onChange={setReason}
          required
          value={reason}
        />
      </form>
    </Dialog>
  );
}

export function CbsDialog({
  vehicleId,
  rule,
  today,
  currentKm,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  rule: MaintenanceRuleDto;
  today: string;
  currentKm: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const [observedOn, setObservedOn] = useState(today);
  const [dueOn, setDueOn] = useState("");
  const [remainingKm, setRemainingKm] = useState("");
  const [odometerKm, setOdometerKm] = useState(currentKm ?? "");
  const [notes, setNotes] = useState("");
  const formId = `${id}-cbs`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      vehicleUrl(vehicleId, "maintenance-cbs-readings"),
      "POST",
      {
        ruleId: rule.id,
        observedOn,
        dueOn: dueOn || null,
        remainingKm: toIntegerOrNull(remainingKm),
        odometerKm: odometerKm || null,
        notes: notes || null,
      },
      "CBS 读数已保存",
      () => onOpenChange(false),
    );
  }

  return (
    <Dialog
      className="max-w-lg"
      description="照车辆仪表或 App 上的 CBS 显示填写；以最新一次读数为准。"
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
      title={`录入 CBS：${rule.current.itemName}`}
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <TextField
          id={`${id}-observed`}
          label="读数日期"
          onChange={setObservedOn}
          required
          type="date"
          value={observedOn}
        />
        <div className="grid grid-cols-2 gap-4">
          <TextField
            id={`${id}-due`}
            label="显示的到期日"
            onChange={setDueOn}
            type="date"
            value={dueOn}
          />
          <TextField
            id={`${id}-remaining`}
            inputMode="numeric"
            label="显示的剩余公里"
            onChange={setRemainingKm}
            value={remainingKm}
          />
        </div>
        <TextField
          hint="用于换算到期里程"
          id={`${id}-odo`}
          inputMode="decimal"
          label="读数时的里程（公里）"
          onChange={setOdometerKm}
          value={odometerKm}
        />
        <Field id={`${id}-notes`} label="备注（可选）">
          <Textarea
            id={`${id}-notes`}
            maxLength={500}
            onChange={(event) => setNotes(event.target.value)}
            rows={2}
            value={notes}
          />
        </Field>
      </form>
    </Dialog>
  );
}

const IMPORT_EXAMPLE =
  "项目,类型,日期,里程,备注\n机油,更换,2024-05-12,15000,\n制动液,更换,2023,,只记得年份";

export function ImportDialog({
  vehicleId,
  open,
  onOpenChange,
}: {
  vehicleId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const { error, setError, isPending, submit } = useKnowledgeSubmit();
  const [csv, setCsv] = useState("");
  const [preview, setPreview] = useState<ImportPreviewDto | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const formId = `${id}-import`;
  const url = adminVehicleUrl(vehicleId, "maintenance-import");

  async function handlePreview() {
    setError(null);
    setIsChecking(true);
    const result = await sendJsonRequest<{ preview: ImportPreviewDto }>(
      url,
      "POST",
      { mode: "preview", csv },
      "暂时无法检查，请稍后重试",
    );
    setIsChecking(false);

    if (!result.ok) {
      setPreview(null);
      setError(result.message);
      return;
    }

    setPreview(result.data.preview);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit<{ message: string }>(
      url,
      "POST",
      { mode: "commit", csv },
      (data) => data.message,
      () => {
        setCsv("");
        setPreview(null);
        onOpenChange(false);
      },
    );
  }

  const canImport =
    preview !== null &&
    !preview.tooManyRows &&
    preview.errorCount === 0 &&
    preview.importableCount > 0;

  return (
    <Dialog
      className="max-w-3xl"
      description="粘贴 CSV：项目,类型,日期,里程,备注。日期可为 YYYY-MM-DD、YYYY-MM、YYYY 或留空。先检查，没有错误才能导入；重复的行会跳过。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => onOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button
            disabled={isPending || isChecking || !csv.trim()}
            onClick={() => void handlePreview()}
            variant="outline"
          >
            {isChecking ? "正在检查…" : "检查"}
          </Button>
          <Button
            disabled={isPending || !canImport}
            form={formId}
            type="submit"
          >
            {isPending
              ? "正在导入…"
              : preview && (preview.tooManyRows || preview.errorCount > 0)
                ? "先修正错误"
                : preview
                  ? `导入 ${preview.importableCount} 条`
                  : "导入"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={onOpenChange}
      open={open}
      title="CSV 补录历史"
    >
      <form className="space-y-4" id={formId} onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <Field id={`${id}-csv`} label="CSV 内容">
          <Textarea
            className="font-mono text-xs"
            id={`${id}-csv`}
            onChange={(event) => {
              setCsv(event.target.value);
              setPreview(null);
            }}
            placeholder={IMPORT_EXAMPLE}
            rows={6}
            value={csv}
          />
        </Field>
        {preview ? (
          preview.tooManyRows ? (
            <InlineAlert
              message="行数超过上限（500 行），请分批导入"
              variant="error"
            />
          ) : (
            <div>
              <p className="text-muted-foreground text-sm">
                共 {preview.rows.length} 行：可导入 {preview.importableCount}
                ，重复 {preview.duplicateCount}，错误 {preview.errorCount}
              </p>
              <div className="border-border mt-2 max-h-72 overflow-auto rounded-lg border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-soft text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5">行</th>
                      <th className="px-2 py-1.5">项目</th>
                      <th className="px-2 py-1.5">类型</th>
                      <th className="px-2 py-1.5">日期</th>
                      <th className="px-2 py-1.5">里程</th>
                      <th className="px-2 py-1.5">结果</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row) => (
                      <tr className="border-border border-t" key={row.line}>
                        <td className="px-2 py-1.5">{row.line}</td>
                        <td className="px-2 py-1.5">{row.itemName}</td>
                        <td className="px-2 py-1.5">
                          {row.kind
                            ? MAINTENANCE_EVENT_KIND_LABELS[row.kind]
                            : "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          {row.performedOn ?? "未知"}
                          {row.datePrecision &&
                          row.datePrecision !== "DAY" &&
                          row.datePrecision !== "UNKNOWN"
                            ? `（${MAINTENANCE_DATE_PRECISION_LABELS[row.datePrecision]}）`
                            : ""}
                        </td>
                        <td className="px-2 py-1.5">{row.odometerKm ?? "—"}</td>
                        <td className="px-2 py-1.5">
                          {row.errors.length > 0 ? (
                            <span className="text-danger">
                              {row.errors.join("；")}
                            </span>
                          ) : row.duplicate ? (
                            <span className="text-muted-foreground">
                              重复，跳过
                            </span>
                          ) : (
                            <span className="text-success">可导入</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : null}
      </form>
    </Dialog>
  );
}
