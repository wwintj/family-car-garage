import { CircleGauge, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { APP_NAME } from "@/lib/constants";
import {
  getAuthenticatedRedirect,
  getSafeAuthenticatedCallbackUrl,
} from "@/server/auth/authenticated-redirect";
import { getCurrentUser } from "@/server/auth/current-user";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string | string[] }>;
}) {
  const requestedCallbackUrl = (await searchParams).callbackUrl;
  const callbackUrl = getSafeAuthenticatedCallbackUrl(requestedCallbackUrl);
  const user = await getCurrentUser();

  if (user) {
    redirect(
      getAuthenticatedRedirect({
        callbackUrl,
        mustChangePassword: user.mustChangePassword,
      }),
    );
  }

  return (
    <main className="bg-background min-h-dvh lg:grid lg:grid-cols-[52fr_48fr]">
      <section className="from-primary to-primary-gradient-end relative hidden overflow-hidden bg-linear-to-br p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
        <div
          aria-hidden="true"
          className="absolute -top-28 -right-28 size-112 rounded-full border border-white/15"
        />
        <div
          aria-hidden="true"
          className="absolute top-16 -right-6 size-72 rounded-full border border-white/15"
        />
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-[10px] border border-white/20 bg-white/10">
            <CircleGauge aria-hidden="true" className="size-5" />
          </span>
          <span>
            <span className="block text-sm font-semibold tracking-wide">
              {APP_NAME}
            </span>
            <span className="mt-0.5 block text-xs text-white/65">
              家庭车辆管理
            </span>
          </span>
        </div>
        <div className="relative max-w-xl">
          <p className="text-sm font-medium text-white/75">
            家庭专用 · 私密访问
          </p>
          <h1 className="mt-5 text-5xl leading-tight font-semibold tracking-tight">
            一家人的车辆，
            <br />
            都在这里安心管理。
          </h1>
          <p className="mt-6 max-w-lg leading-7 text-white/70">
            集中记录家庭车辆、使用成员、保养维修和日常费用。
            <br />
            仅受邀的家庭成员可以登录访问。
          </p>
        </div>
        <div className="relative flex items-center gap-2 text-xs text-white/65">
          <ShieldCheck aria-hidden="true" className="size-4" />
          私密系统 · 不开放注册
        </div>
      </section>

      <section className="bg-auth-panel min-h-dvh overflow-y-auto px-5 py-8 sm:px-8 lg:flex lg:items-center lg:justify-center lg:py-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="bg-primary-soft/60 mb-12 flex items-center gap-3 rounded-xl px-4 py-3 lg:hidden">
            <span className="border-border bg-surface text-primary flex size-10 items-center justify-center rounded-[10px] border shadow-sm">
              <CircleGauge aria-hidden="true" className="size-5" />
            </span>
            <span>
              <span className="text-foreground block text-sm font-semibold tracking-wide">
                {APP_NAME}
              </span>
              <span className="text-muted-foreground mt-0.5 block text-xs">
                家庭车辆管理
              </span>
            </span>
          </div>

          <p className="text-primary text-sm font-medium">家庭成员入口</p>
          <h2 className="text-foreground mt-2 text-3xl font-semibold tracking-tight">
            登录
          </h2>
          <p className="text-muted-foreground mt-3 text-sm leading-6">
            使用管理员提供的用户名和密码进入系统。
          </p>

          <LoginForm callbackUrl={callbackUrl ?? undefined} />
        </div>
      </section>
    </main>
  );
}
