import { CircleGauge, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { LogoutButton } from "@/components/logout-button";
import { APP_NAME } from "@/lib/constants";
import {
  AuthenticationError,
  PasswordChangeRequiredError,
  requireUser,
} from "@/server/auth/current-user";

export const dynamic = "force-dynamic";

const ROLE_LABELS = {
  SUPER_ADMIN: "超级管理员",
  FAMILY_ADMIN: "家庭管理员",
  MEMBER: "家庭成员",
} as const;

export default async function DashboardPage() {
  let authenticated;

  try {
    authenticated = await requireUser();
  } catch (error) {
    if (error instanceof PasswordChangeRequiredError) {
      redirect("/account/change-password");
    }

    if (error instanceof AuthenticationError) {
      redirect("/login");
    }

    throw error;
  }
  const { session } = authenticated;

  return (
    <main className="min-h-screen bg-neutral-100 px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-col gap-5 border-b border-neutral-300 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-full border border-neutral-300 bg-white shadow-sm">
              <CircleGauge aria-hidden="true" className="size-4" />
            </span>
            <div>
              <p className="font-medium tracking-wide text-neutral-950">
                {APP_NAME}
              </p>
              <p className="text-xs text-neutral-500">家庭车辆管理系统</p>
            </div>
          </div>
          <LogoutButton />
        </header>

        <section className="mt-12 rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-600">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            认证系统已启用
          </div>
          <h1 className="mt-5 text-3xl font-semibold tracking-tight text-neutral-950 sm:text-4xl">
            欢迎，{session.user.displayName}
          </h1>
          <p className="mt-3 text-sm leading-6 text-neutral-600">
            当前角色：{ROLE_LABELS[session.user.role]}
          </p>
          <div className="mt-10 border-t border-neutral-200 pt-6 text-sm leading-6 text-neutral-500">
            车辆业务模块尚未启用。当前页面仅用于确认认证与 Session
            基础闭环正常。
          </div>
        </section>
      </div>
    </main>
  );
}
