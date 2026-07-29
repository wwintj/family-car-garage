"use client";

import { useState } from "react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LOGIN_FAILURE_MESSAGE } from "@/lib/auth-messages";

export function LoginForm() {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{
    kind: "error" | "success";
    message: string;
  } | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    const formData = new FormData(event.currentTarget);
    setIsSubmitting(true);
    setToast(null);

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: formData.get("username"),
          password: formData.get("password"),
        }),
      });
      const result = (await response.json()) as {
        message?: string;
        redirectTo?: string;
      };

      if (!response.ok || !result.redirectTo) {
        setToast({
          kind: "error",
          message:
            response.status === 401
              ? LOGIN_FAILURE_MESSAGE
              : (result.message ?? "登录暂时不可用，请稍后重试"),
        });
        return;
      }

      setToast({ kind: "success", message: "登录成功，正在进入系统" });
      router.replace(result.redirectTo);
      router.refresh();
    } catch {
      setToast({ kind: "error", message: "登录暂时不可用，请稍后重试" });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={handleSubmit}>
      {toast ? (
        <div
          aria-live="assertive"
          className={
            toast.kind === "error"
              ? "rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              : "rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          }
          role="status"
        >
          {toast.message}
        </div>
      ) : null}

      <div className="space-y-2">
        <label
          className="text-sm font-medium text-neutral-800"
          htmlFor="username"
        >
          用户名
        </label>
        <div className="relative">
          <UserRound
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400"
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
          className="text-sm font-medium text-neutral-800"
          htmlFor="password"
        >
          密码
        </label>
        <div className="relative">
          <LockKeyhole
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-neutral-400"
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
            className="absolute top-1/2 right-0 -translate-y-1/2 text-neutral-500 hover:bg-transparent hover:text-neutral-900"
            onClick={() => setShowPassword((current) => !current)}
            size="icon"
            type="button"
            variant="outline"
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
