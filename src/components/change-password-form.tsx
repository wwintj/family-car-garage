"use client";

import { useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE,
} from "@/lib/password-policy";

type PasswordFieldProps = {
  id: string;
  label: string;
  autoComplete: "current-password" | "new-password";
};

function PasswordField({ id, label, autoComplete }: PasswordFieldProps) {
  const [isVisible, setIsVisible] = useState(false);

  return (
    <div className="space-y-2">
      <label className="text-foreground text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <LockKeyhole
          aria-hidden="true"
          className="text-subtle-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
        />
        <Input
          autoComplete={autoComplete}
          className="pr-12 pl-10"
          id={id}
          name={id}
          required
          type={isVisible ? "text" : "password"}
        />
        <Button
          aria-label={isVisible ? `隐藏${label}` : `显示${label}`}
          aria-pressed={isVisible}
          className="text-muted-foreground hover:text-primary absolute top-1/2 right-0 -translate-y-1/2 rounded-l-none"
          onClick={() => setIsVisible((current) => !current)}
          size="icon"
          type="button"
          variant="ghost"
        >
          {isVisible ? (
            <EyeOff aria-hidden="true" className="size-4" />
          ) : (
            <Eye aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>
    </div>
  );
}

export function ChangePasswordForm() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: "error" | "success";
    message: string;
  } | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    setIsSubmitting(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          currentPassword: formData.get("currentPassword"),
          newPassword: formData.get("newPassword"),
          confirmPassword: formData.get("confirmPassword"),
        }),
      });
      const result = (await response.json()) as {
        message?: string;
        redirectTo?: string;
      };

      if (!response.ok || !result.redirectTo) {
        setFeedback({
          variant: "error",
          message: result.message ?? "密码修改失败",
        });
        return;
      }

      setFeedback({
        variant: "success",
        message: result.message ?? "密码修改成功",
      });
      router.replace(result.redirectTo);
      router.refresh();
    } catch {
      setFeedback({
        variant: "error",
        message: "密码修改暂时不可用，请稍后重试",
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      {feedback ? (
        <InlineAlert message={feedback.message} variant={feedback.variant} />
      ) : null}

      <PasswordField
        autoComplete="current-password"
        id="currentPassword"
        label="当前密码"
      />
      <PasswordField
        autoComplete="new-password"
        id="newPassword"
        label="新密码"
      />
      <PasswordField
        autoComplete="new-password"
        id="confirmPassword"
        label="确认新密码"
      />

      <p className="text-muted-foreground text-xs leading-5">
        {PASSWORD_MIN_LENGTH_MESSAGE}，最多 {PASSWORD_MAX_LENGTH}{" "}
        个字符，且不能全部为空白字符。
      </p>

      <Button className="w-full" disabled={isSubmitting} type="submit">
        {isSubmitting ? "正在保存…" : "修改密码"}
      </Button>
    </form>
  );
}
