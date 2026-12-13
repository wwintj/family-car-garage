"use client";

import {
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from "react";
import { Copy, FileUp, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast-provider";
import { formatEnergyDateTime } from "@/lib/energy-record-format";
import {
  buildObdReadings,
  guessObdColumns,
  headerUsesMiles,
  OBD_IMPORT_MAX_FILE_BYTES,
  OBD_IMPORT_MAX_ROWS,
  parseObdCsv,
  type ObdColumnMap,
  type ObdDistanceUnit,
  type ObdField,
  type ObdParseResult,
  type ObdSampling,
} from "@/lib/obd-import";
import { observationShortcutPath } from "@/lib/quick-add";
import {
  canRecordFuelLevel,
  canRecordSoc,
} from "@/lib/vehicle-observation-types";
import type { VehiclePowertrain } from "@/lib/vehicle-types";

type ImportResult = {
  created: number;
  duplicates: number;
  skipped: { observedAt: string; reason: string }[];
};

const SKIP_REASON_LABELS: Record<string, string> = {
  ROLLBACK: "里程比相邻读数低（倒退）",
  INCOMPATIBLE_FIELD: "该车型不能记录这一项",
};

function isImportResult(value: unknown): value is ImportResult {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.created === "number" &&
    typeof body.duplicates === "number" &&
    Array.isArray(body.skipped)
  );
}

function ObdImportDialog({
  vehicleId,
  powertrain,
  onClose,
}: {
  vehicleId: string;
  powertrain: VehiclePowertrain;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const idPrefix = useId();
  const allowFuel = canRecordFuelLevel(powertrain);
  const allowSoc = canRecordSoc(powertrain);
  const [parsed, setParsed] = useState<ObdParseResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [columns, setColumns] = useState<ObdColumnMap>({});
  const [unit, setUnit] = useState<ObdDistanceUnit>("km");
  const [sampling, setSampling] = useState<ObdSampling>("day");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [isPending, setIsPending] = useState(false);

  const fields: { field: ObdField; label: string }[] = [
    { field: "time", label: "时间" },
    { field: "odometer", label: "里程" },
    ...(allowFuel ? [{ field: "fuel" as const, label: "油量 %" }] : []),
    ...(allowSoc ? [{ field: "soc" as const, label: "电量 %" }] : []),
    { field: "range", label: "续航" },
  ];

  const built = useMemo(
    () =>
      parsed
        ? buildObdReadings(parsed, {
            columns,
            distanceUnit: unit,
            sampling,
            allowFuel,
            allowSoc,
          })
        : null,
    [parsed, columns, unit, sampling, allowFuel, allowSoc],
  );

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setError(null);
    setResult(null);
    setParsed(null);

    if (!file) return;

    if (file.size > OBD_IMPORT_MAX_FILE_BYTES) {
      setError("文件超过 5 MB，请在 OBD App 里缩短导出的时间段");
      return;
    }

    try {
      const next = parseObdCsv(await file.text());

      if (next.headers.length < 2 || next.rows.length === 0) {
        setError("没有读到表格内容，请选择 OBD App 导出的 CSV 文件");
        return;
      }

      const guessed = guessObdColumns(next.headers);
      setParsed(next);
      setFileName(file.name);
      setColumns(guessed);
      setUnit(
        headerUsesMiles(
          guessed.odometer === undefined
            ? undefined
            : next.headers[guessed.odometer],
        )
          ? "mi"
          : "km",
      );
    } catch {
      setError("文件无法读取");
    }
  }

  async function submit() {
    if (!built || built.readings.length === 0 || isPending) return;
    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(
        `/api/vehicles/${encodeURIComponent(vehicleId)}/observations/import`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ readings: built.readings }),
        },
      );
      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        body = null;
      }

      if (!response.ok || !isImportResult(body)) {
        const message =
          typeof body === "object" &&
          body !== null &&
          typeof (body as { message?: unknown }).message === "string"
            ? (body as { message: string }).message
            : "读数暂时无法导入，请稍后重试";
        setError(message);
        return;
      }

      setResult(body);
      if (body.created > 0) {
        toast.success(`已导入 ${body.created} 条读数`);
        router.refresh();
      }
    } catch {
      setError("读数暂时无法导入，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  const droppedLines = built
    ? [
        [built.dropped.badTime, "时间无法识别"],
        [built.dropped.noValue, "没有可用读数"],
        [built.dropped.outOfRange, "数值超出范围"],
        [built.dropped.future, "时间晚于现在"],
        [
          built.dropped.overLimit,
          `超过 ${OBD_IMPORT_MAX_ROWS} 条，只保留最近的`,
        ],
      ].filter(([count]) => Number(count) > 0)
    : [];

  return (
    <Dialog
      className="max-w-2xl"
      description="选择 OBD App（如 Car Scanner、Torque）导出的 CSV 记录。文件只在本机浏览器里读取，只上传整理后的读数。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button disabled={isPending} onClick={onClose} variant="outline">
            {result ? "完成" : "取消"}
          </Button>
          {result ? null : (
            <Button
              disabled={isPending || !built || built.readings.length === 0}
              onClick={() => void submit()}
            >
              {isPending
                ? "正在导入…"
                : `导入 ${built?.readings.length ?? 0} 条读数`}
            </Button>
          )}
        </div>
      }
      isPending={isPending}
      onOpenChange={(open) => {
        if (!open && !isPending) onClose();
      }}
      open
      title="导入 OBD 记录"
    >
      <div className="space-y-5">
        {error ? <InlineAlert message={error} variant="error" /> : null}

        {result ? (
          <div className="space-y-2 text-sm" role="status">
            <p className="text-foreground font-medium">
              新增 {result.created} 条，重复跳过 {result.duplicates} 条
              {result.skipped.length > 0
                ? `，未导入 ${result.skipped.length} 条`
                : ""}
              。
            </p>
            {result.skipped.length > 0 ? (
              <ul className="text-muted-foreground max-h-40 list-disc space-y-1 overflow-y-auto pl-5">
                {result.skipped.slice(0, 20).map((item) => (
                  <li key={`${item.observedAt}-${item.reason}`}>
                    {formatEnergyDateTime(item.observedAt)}：
                    {SKIP_REASON_LABELS[item.reason] ?? item.reason}
                  </li>
                ))}
              </ul>
            ) : null}
            {result.skipped.some((item) => item.reason === "ROLLBACK") ? (
              <p className="text-muted-foreground">
                里程倒退的读数不会自动确认。确有其事（如更换仪表）时请手动记录。
              </p>
            ) : null}
          </div>
        ) : (
          <>
            <label className="block space-y-2" htmlFor={`${idPrefix}-file`}>
              <span className="text-foreground text-sm font-medium">
                CSV 文件
              </span>
              <input
                accept=".csv,.txt,text/csv,text/plain"
                className="text-foreground file:border-border file:bg-surface-soft file:text-foreground block w-full text-sm file:mr-3 file:rounded-md file:border file:px-3 file:py-1.5"
                disabled={isPending}
                id={`${idPrefix}-file`}
                onChange={(event) => void handleFile(event)}
                type="file"
              />
            </label>

            {parsed ? (
              <>
                <p className="text-muted-foreground text-sm break-words">
                  {fileName}：共 {parsed.rows.length}{" "}
                  行。请核对每一项对应的列，没有的选“不导入”。
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {fields.map(({ field, label }) => (
                    <label
                      className="space-y-2"
                      htmlFor={`${idPrefix}-${field}`}
                      key={field}
                    >
                      <span className="text-foreground text-sm font-medium">
                        {label}
                      </span>
                      <Select
                        disabled={isPending}
                        id={`${idPrefix}-${field}`}
                        onChange={(event) =>
                          setColumns((current) => ({
                            ...current,
                            [field]:
                              event.target.value === ""
                                ? undefined
                                : Number(event.target.value),
                          }))
                        }
                        value={columns[field]?.toString() ?? ""}
                      >
                        <option value="">不导入</option>
                        {parsed.headers.map((header, index) => (
                          <option key={`${index}-${header}`} value={index}>
                            {header || `第 ${index + 1} 列`}
                          </option>
                        ))}
                      </Select>
                    </label>
                  ))}
                  <label className="space-y-2" htmlFor={`${idPrefix}-unit`}>
                    <span className="text-foreground text-sm font-medium">
                      里程 / 续航单位
                    </span>
                    <Select
                      disabled={isPending}
                      id={`${idPrefix}-unit`}
                      onChange={(event) =>
                        setUnit(event.target.value === "mi" ? "mi" : "km")
                      }
                      value={unit}
                    >
                      <option value="km">公里（km）</option>
                      <option value="mi">英里（mi），自动换算</option>
                    </Select>
                  </label>
                  <label className="space-y-2" htmlFor={`${idPrefix}-sampling`}>
                    <span className="text-foreground text-sm font-medium">
                      保留频率
                    </span>
                    <Select
                      disabled={isPending}
                      id={`${idPrefix}-sampling`}
                      onChange={(event) =>
                        setSampling(
                          event.target.value === "hour" ? "hour" : "day",
                        )
                      }
                      value={sampling}
                    >
                      <option value="day">每天最后一条</option>
                      <option value="hour">每小时最后一条</option>
                    </Select>
                  </label>
                </div>

                {built ? (
                  <div className="border-border bg-surface-soft space-y-1 rounded-lg border px-4 py-3 text-sm">
                    <p className="text-foreground font-medium">
                      将导入 {built.readings.length} 条读数
                      {built.readings.length > 0
                        ? `（${formatEnergyDateTime(built.readings[0]!.observedAt)} 至 ${formatEnergyDateTime(built.readings.at(-1)!.observedAt)}）`
                        : ""}
                    </p>
                    {columns.time === undefined ? (
                      <p className="text-danger">请选择时间列。</p>
                    ) : null}
                    {droppedLines.map(([count, label]) => (
                      <p className="text-muted-foreground" key={String(label)}>
                        {label}：{count} 行
                      </p>
                    ))}
                    <p className="text-muted-foreground">
                      很多车的 OBD
                      不提供总里程，这种情况下只会导入油量、电量等数值。
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}

function subscribeNothing() {
  return () => undefined;
}

function ShortcutGuide({ vehicleId }: { vehicleId: string }) {
  const toast = useToast();
  const origin = useSyncExternalStore(
    subscribeNothing,
    () => window.location.origin,
    () => "",
  );
  const path = observationShortcutPath(vehicleId);

  const link = `${origin}${path}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success("链接已复制");
    } catch {
      toast.error("无法复制，请长按链接手动复制");
    }
  }

  return (
    <details className="border-border bg-surface rounded-xl border p-5 shadow-sm">
      <summary className="text-foreground flex cursor-pointer items-center gap-2 font-medium">
        <Smartphone aria-hidden="true" className="text-primary size-4" />用
        iPhone 快捷指令记里程
      </summary>
      <div className="text-muted-foreground mt-4 space-y-3 text-sm">
        <p>
          快捷指令只负责打开下面的链接并填好里程，保存前仍要在网页里核对并点“记录读数”，需要已经登录。
        </p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>打开“快捷指令”App，新建快捷指令。</li>
          <li>添加“要求输入”，类型选“数字”，提示写“当前里程”。</li>
          <li>添加“文本”，粘贴下面的链接，并在末尾插入变量“提供的输入”。</li>
          <li>添加“打开 URL”，输入选上一步的文本。</li>
          <li>可以把快捷指令添加到主屏幕或用 Siri 运行。</li>
        </ol>
        <div className="border-border bg-surface-soft flex items-start gap-2 rounded-lg border px-3 py-2">
          <code className="text-foreground min-w-0 flex-1 text-xs break-all">
            {link}
          </code>
          <Button
            aria-label="复制快捷指令链接"
            onClick={() => void copy()}
            size="sm"
            variant="ghost"
          >
            <Copy aria-hidden="true" className="size-4" />
          </Button>
        </div>
        <p>
          也可以在链接后加 &amp;fuel=、&amp;soc=、&amp;range=
          预填油量、电量和续航。
        </p>
      </div>
    </details>
  );
}

/** M14: optional ways to add readings besides the manual form. */
export function ObservationIntakeTools({
  vehicleId,
  powertrain,
}: {
  vehicleId: string;
  powertrain: VehiclePowertrain;
}) {
  const [isImportOpen, setIsImportOpen] = useState(false);

  return (
    <section aria-labelledby="observation-intake" className="mt-8">
      <h2
        className="text-foreground text-lg font-semibold"
        id="observation-intake"
      >
        其他录入方式
      </h2>
      <p className="text-muted-foreground mt-1 text-sm">
        可选功能，不用也不影响正常记录。
      </p>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="border-border bg-surface rounded-xl border p-5 shadow-sm">
          <p className="text-foreground flex items-center gap-2 font-medium">
            <FileUp aria-hidden="true" className="text-primary size-4" />
            导入 OBD 记录
          </p>
          <p className="text-muted-foreground mt-2 text-sm">
            用蓝牙 OBD 接头和手机 App 读取车辆数据后，把导出的 CSV
            记录导入这里。只读取数据，不会改动车辆。
          </p>
          <Button
            className="mt-4"
            onClick={() => setIsImportOpen(true)}
            variant="outline"
          >
            选择文件导入
          </Button>
        </div>
        <ShortcutGuide vehicleId={vehicleId} />
      </div>
      {isImportOpen ? (
        <ObdImportDialog
          onClose={() => setIsImportOpen(false)}
          powertrain={powertrain}
          vehicleId={vehicleId}
        />
      ) : null}
    </section>
  );
}
