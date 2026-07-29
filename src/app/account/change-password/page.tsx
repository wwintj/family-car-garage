import { CircleGauge, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/change-password-form";
import { APP_NAME } from "@/lib/constants";
import {
  AuthenticationError,
  requireAuthenticatedUser,
} from "@/server/auth/current-user";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  let authenticated;

  try {
    authenticated = await requireAuthenticatedUser();
  } catch (error) {
    if (error instanceof AuthenticationError) {
      redirect("/login");
    }

    throw error;
  }
  const { session } = authenticated;

  return (
    <main className="flex min-h-screen items-center justify-center bg-neutral-100 px-5 py-10 sm:px-8">
      <section className="w-full max-w-md rounded-xl border border-neutral-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-full border border-neutral-300 bg-neutral-50">
            <CircleGauge aria-hidden="true" className="size-4" />
          </span>
          <span className="text-sm font-medium tracking-wide">{APP_NAME}</span>
        </div>

        <div className="mt-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-600">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            账户安全
          </div>
          <h1 className="mt-4 text-3xl font-semibold tracking-tight text-neutral-950">
            {session.user.mustChangePassword
              ? "首次登录，请修改密码"
              : "修改密码"}
          </h1>
          <p className="mt-3 text-sm leading-6 text-neutral-600">
            为保护家庭信息，请验证当前密码并设置新的长密码。
          </p>
        </div>

        <ChangePasswordForm />
      </section>
    </main>
  );
}
