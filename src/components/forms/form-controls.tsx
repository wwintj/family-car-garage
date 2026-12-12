"use client";

import { Input } from "@/components/ui/input";

export type JsonRequestResult<T = Record<string, unknown>> =
  { ok: true; data: T } | { ok: false; message: string };

/** JSON request helper: returns the server's message, never throws. */
export async function sendJsonRequest<T = Record<string, unknown>>(
  url: string,
  method: "POST" | "PATCH" | "PUT" | "DELETE",
  body: unknown,
  fallback: string,
): Promise<JsonRequestResult<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data: unknown = null;

    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const message =
        typeof data === "object" &&
        data !== null &&
        "message" in data &&
        typeof data.message === "string"
          ? data.message
          : fallback;

      return { ok: false, message };
    }

    return { ok: true, data: (data ?? {}) as T };
  } catch {
    return { ok: false, message: fallback };
  }
}

export function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-2" htmlFor={id}>
      <span className="text-foreground text-sm font-medium">{label}</span>
      {children}
      {hint ? (
        <span className="text-muted-foreground block text-xs">{hint}</span>
      ) : null}
    </label>
  );
}

export function TextField({
  id,
  label,
  hint,
  value,
  onChange,
  disabled,
  ...props
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
} & Omit<React.ComponentProps<"input">, "id" | "value" | "onChange">) {
  return (
    <Field hint={hint} id={id} label={label}>
      <Input
        disabled={disabled}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        value={value}
        {...props}
      />
    </Field>
  );
}

export function CheckboxField({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-start gap-3">
      <input
        checked={checked}
        className="accent-primary mt-1 size-4"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span className="text-sm">
        <span className="text-foreground font-medium">{label}</span>
        {description ? (
          <span className="text-muted-foreground block">{description}</span>
        ) : null}
      </span>
    </label>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "danger" | "primary";
  children: React.ReactNode;
}) {
  const tones = {
    neutral: "bg-surface-soft text-muted-foreground",
    success: "bg-success-soft text-success",
    danger: "bg-danger-soft text-danger",
    primary: "bg-primary-soft text-primary",
  } as const;

  return (
    <span
      className={`${tones[tone]} inline-flex rounded-full px-2 py-0.5 text-xs font-medium`}
    >
      {children}
    </span>
  );
}

export function toIntegerOrNull(value: string): number | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : Number(trimmed);
}
