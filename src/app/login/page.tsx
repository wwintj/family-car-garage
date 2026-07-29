import Link from "next/link";
import { ArrowLeft, CircleGauge, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/login-form";
import { APP_NAME } from "@/lib/constants";
import { getCurrentUser } from "@/server/auth/current-user";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();

  if (user) {
    redirect(
      user.mustChangePassword ? "/account/change-password" : "/dashboard",
    );
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden bg-neutral-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden="true"
          className="absolute -top-24 -right-24 size-112 rounded-full border border-white/10"
        />
        <div
          aria-hidden="true"
          className="absolute top-20 -right-4 size-72 rounded-full border border-white/10"
        />
        <div className="relative flex items-center gap-3 text-sm text-neutral-300">
          <span className="flex size-9 items-center justify-center rounded-full border border-white/15 bg-white/5">
            <CircleGauge aria-hidden="true" className="size-4" />
          </span>
          <span className="font-medium tracking-wide">{APP_NAME}</span>
        </div>
        <div className="relative max-w-xl">
          <p className="text-sm tracking-widest text-neutral-400 uppercase">
            Private access
          </p>
          <h1 className="mt-5 text-5xl leading-tight font-medium tracking-tight">
            家庭车辆信息，
            <br />
            安心留在家庭内部。
          </h1>
          <p className="mt-6 max-w-md leading-7 text-neutral-400">
            系统仍在初始化阶段。正式启用后，仅授权的家庭成员可以访问相应车辆。
          </p>
        </div>
        <div className="relative flex items-center gap-2 text-xs text-neutral-500">
          <ShieldCheck aria-hidden="true" className="size-4" />
          私密系统 · 禁止公开注册
        </div>
      </section>

      <section className="flex items-center justify-center bg-neutral-50 px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <Link
            className="mb-12 inline-flex items-center gap-2 text-sm text-neutral-500 transition-colors hover:text-neutral-900 focus-visible:ring-2 focus-visible:ring-neutral-400 focus-visible:outline-none"
            href="/"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            返回首页
          </Link>

          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-full border border-neutral-300 bg-white shadow-sm">
              <CircleGauge aria-hidden="true" className="size-4" />
            </span>
            <span className="text-sm font-medium tracking-wide">
              {APP_NAME}
            </span>
          </div>

          <p className="text-sm font-medium text-neutral-500">家庭成员入口</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-tight text-neutral-950">
            登录
          </h2>
          <p className="mt-3 text-sm leading-6 text-neutral-600">
            使用管理员提供的用户名和密码进入系统。
          </p>

          <LoginForm />
        </div>
      </section>
    </main>
  );
}
