"use client";

import { useState } from "react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { LOGIN_FAILURE_MESSAGE } from "@/lib/auth-messages";

export function LoginForm({ callbackUrl }: { callbackUrl?: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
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
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: formData.get("username"),
          password: formData.get("password"),
          ...(callbackUrl ? { callbackUrl } : {}),
        }),
      });
      const result = (await response.json()) as {
        message?: string;
        redirectTo?: string;
      };

      if (!response.ok || !result.redirectTo) {
        setFeedback({
          variant: "error",
          message:
            response.status === 401
              ? LOGIN_FAILURE_MESSAGE
              : (result.message ?? "登录暂时不可用，请稍后重试"),
        });
        return;
      }

      setFeedback({
        variant: "success",
        message: "登录成功，正在进入系统",
      });
      router.replace(result.redirectTo);
      router.refresh();
    } catch {
      setFeedback({
        variant: "error",
        message: "登录暂时不可用，请稍后重试",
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

      <div className="space-y-2">
        <label
          className="text-foreground text-sm font-medium"
          htmlFor="username"
        >
          用户名
        </label>
        <div className="relative">
          <UserRound
            aria-hidden="true"
            className="text-subtle-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            autoComplete="username"
            className="pl-10"
            id="username"
            name="username"
            placeholder="请输入用户名"
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <label
          className="text-foreground text-sm font-medium"
          htmlFor="password"
        >
          密码
        </label>
        <div className="relative">
          <LockKeyhole
            aria-hidden="true"
            className="text-subtle-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            autoComplete="current-password"
            className="pr-12 pl-10"
            id="password"
            name="password"
            placeholder="请输入密码"
            required
            type={showPassword ? "text" : "password"}
          />
          <Button
            aria-label={showPassword ? "隐藏密码" : "显示密码"}
            aria-pressed={showPassword}
            className="text-muted-foreground hover:text-primary absolute top-1/2 right-0 -translate-y-1/2 rounded-l-none"
            onClick={() => setShowPassword((current) => !current)}
            size="icon"
            type="button"
            variant="ghost"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" className="size-4" />
            ) : (
              <Eye aria-hidden="true" className="size-4" />
            )}
          </Button>
        </div>
      </div>

      <Button className="w-full" disabled={isSubmitting} type="submit">
        {isSubmitting ? "正在登录…" : "登录"}
      </Button>
    </form>
  );
}
