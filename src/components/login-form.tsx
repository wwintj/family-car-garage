"use client";

import { useState } from "react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <form
      className="mt-8 space-y-5"
      onSubmit={(event) => event.preventDefault()}
    >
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

      <Button className="w-full" type="submit">
        登录
      </Button>

      <p className="text-center text-xs leading-5 text-neutral-500">
        当前为界面预览，身份认证尚未启用。
      </p>
    </form>
  );
}
