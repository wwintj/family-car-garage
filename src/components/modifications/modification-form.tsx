"use client";

import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { CheckboxField, TextField } from "@/components/forms/form-controls";
import {
  DialogFooter,
  useKnowledgeSubmit,
} from "@/components/knowledge/knowledge-shared";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import {
  SelectField,
  TextAreaField,
  orNull,
} from "@/components/warranty/warranty-shared";
import {
  MAX_CANDIDATES,
  MODIFICATION_IMPACTS,
  MODIFICATION_IMPACT_LABELS,
  MODIFICATION_STATUSES,
  MODIFICATION_STATUS_LABELS,
  emptyModificationFields,
  type ModificationFields,
} from "@/lib/modification-types";

type CandidateForm = {
  name: string;
  partId: string;
  url: string;
  estimate: string;
  notes: string;
  chosen: boolean;
};

const IMPACT_OPTIONS = MODIFICATION_IMPACTS.map((value) => ({
  value,
  label: MODIFICATION_IMPACT_LABELS[value],
}));

/** Create (project null) or edit a modification plan. */
export function ModificationDialog({
  open,
  onOpenChange,
  vehicleId,
  projectId,
  initial,
  parts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  projectId: string | null;
  initial: ModificationFields | null;
  parts: { id: string; label: string }[];
}) {
  const id = useId();
  const { error, isPending, submit } = useKnowledgeSubmit();
  const start = initial ?? emptyModificationFields();
  const [form, setForm] = useState({
    title: start.title,
    goal: start.goal ?? "",
    status: start.status,
    budget: start.budget ?? "",
    compliance: start.compliance,
    complianceNote: start.complianceNote ?? "",
    warrantyImpact: start.warrantyImpact,
    warrantyNote: start.warrantyNote ?? "",
    notes: start.notes ?? "",
    reason: "",
  });
  const [candidates, setCandidates] = useState<CandidateForm[]>(
    start.candidates.map((c) => ({
      name: c.name,
      partId: c.partId ?? "",
      url: c.url ?? "",
      estimate: c.estimate ?? "",
      notes: c.notes ?? "",
      chosen: c.chosen,
    })),
  );
  const set = (key: keyof typeof form) => (value: string) =>
    setForm((state) => ({ ...state, [key]: value }));
  const setCandidate = (index: number, patch: Partial<CandidateForm>) =>
    setCandidates((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  const formId = `${id}-modification`;
  const base = `/api/vehicles/${encodeURIComponent(vehicleId)}/modifications`;

  return (
    <Dialog
      className="max-w-2xl"
      description="合规和质保影响默认“未知”。请以车管所、保险和厂家的正式答复为准，系统不做判断。"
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
      title={projectId ? "编辑改装计划" : "新建改装项目"}
    >
      <form
        className="space-y-4"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = {
            title: form.title,
            goal: orNull(form.goal),
            status: form.status,
            budget: orNull(form.budget),
            candidates: candidates.map((c) => ({
              name: c.name,
              partId: orNull(c.partId),
              url: orNull(c.url),
              estimate: orNull(c.estimate),
              notes: orNull(c.notes),
              chosen: c.chosen,
            })),
            compliance: form.compliance,
            complianceNote: orNull(form.complianceNote),
            warrantyImpact: form.warrantyImpact,
            warrantyNote: orNull(form.warrantyNote),
            notes: orNull(form.notes),
          };
          void submit(
            projectId ? `${base}/${encodeURIComponent(projectId)}` : base,
            projectId ? "PATCH" : "POST",
            projectId ? { fields, reason: orNull(form.reason) } : { fields },
            projectId ? "改装计划已更新" : "改装项目已创建",
            () => onOpenChange(false),
          );
        }}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            id={`${id}-title`}
            label="名称"
            maxLength={120}
            onChange={set("title")}
            placeholder="例如：换 19 寸轮毂"
            required
            value={form.title}
          />
          <SelectField
            id={`${id}-status`}
            label="状态"
            onChange={(status) => setForm((s) => ({ ...s, status }))}
            options={MODIFICATION_STATUSES.map((value) => ({
              value,
              label: MODIFICATION_STATUS_LABELS[value],
            }))}
            value={form.status}
          />
          <TextField
            id={`${id}-budget`}
            inputMode="decimal"
            label="预算（元，可选）"
            onChange={set("budget")}
            value={form.budget}
          />
        </div>
        <TextAreaField
          id={`${id}-goal`}
          label="目的（可选）"
          maxLength={2000}
          onChange={set("goal")}
          value={form.goal}
        />
        <fieldset className="space-y-3">
          <legend className="text-foreground text-sm font-medium">
            候选方案
          </legend>
          {candidates.map((candidate, index) => (
            <div
              className="border-border grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
              key={index}
            >
              <TextField
                id={`${id}-c${index}-name`}
                label="名称"
                maxLength={120}
                onChange={(name) => setCandidate(index, { name })}
                required
                value={candidate.name}
              />
              <SelectField
                id={`${id}-c${index}-part`}
                label="对应零件目录（可选）"
                onChange={(partId) => setCandidate(index, { partId })}
                options={[
                  { value: "", label: "不关联" },
                  ...parts.map((part) => ({
                    value: part.id,
                    label: part.label,
                  })),
                ]}
                value={candidate.partId}
              />
              <TextField
                id={`${id}-c${index}-url`}
                label="链接（可选）"
                maxLength={2048}
                onChange={(url) => setCandidate(index, { url })}
                value={candidate.url}
              />
              <TextField
                id={`${id}-c${index}-estimate`}
                inputMode="decimal"
                label="预估价格（元，可选）"
                onChange={(estimate) => setCandidate(index, { estimate })}
                value={candidate.estimate}
              />
              <div className="sm:col-span-2">
                <TextField
                  id={`${id}-c${index}-notes`}
                  label="备注（可选）"
                  maxLength={500}
                  onChange={(notes) => setCandidate(index, { notes })}
                  value={candidate.notes}
                />
              </div>
              <div className="flex items-center justify-between sm:col-span-2">
                <CheckboxField
                  checked={candidate.chosen}
                  label="选定这个方案"
                  onChange={(chosen) => setCandidate(index, { chosen })}
                />
                <Button
                  aria-label={`删除候选 ${index + 1}`}
                  onClick={() =>
                    setCandidates((rows) => rows.filter((_, i) => i !== index))
                  }
                  type="button"
                  variant="ghost"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            disabled={candidates.length >= MAX_CANDIDATES}
            onClick={() =>
              setCandidates((rows) => [
                ...rows,
                {
                  name: "",
                  partId: "",
                  url: "",
                  estimate: "",
                  notes: "",
                  chosen: false,
                },
              ])
            }
            type="button"
            variant="outline"
          >
            <Plus aria-hidden="true" className="size-4" />
            添加候选
          </Button>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            id={`${id}-compliance`}
            label="年检 / 法规影响"
            onChange={(compliance) => setForm((s) => ({ ...s, compliance }))}
            options={IMPACT_OPTIONS}
            value={form.compliance}
          />
          <TextField
            id={`${id}-compliance-note`}
            label="依据（可选）"
            maxLength={500}
            onChange={set("complianceNote")}
            value={form.complianceNote}
          />
          <SelectField
            id={`${id}-warranty`}
            label="对质保的影响"
            onChange={(warrantyImpact) =>
              setForm((s) => ({ ...s, warrantyImpact }))
            }
            options={IMPACT_OPTIONS}
            value={form.warrantyImpact}
          />
          <TextField
            id={`${id}-warranty-note`}
            label="依据（可选）"
            maxLength={500}
            onChange={set("warrantyNote")}
            value={form.warrantyNote}
          />
        </div>
        <TextAreaField
          id={`${id}-notes`}
          label="备注（可选）"
          maxLength={5000}
          onChange={set("notes")}
          value={form.notes}
        />
        {projectId ? (
          <TextField
            id={`${id}-reason`}
            label="修改说明（可选）"
            maxLength={500}
            onChange={set("reason")}
            value={form.reason}
          />
        ) : null}
      </form>
    </Dialog>
  );
}
