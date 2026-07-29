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
    <main className="bg-background flex min-h-dvh items-center justify-center px-5 py-10 sm:px-8">
      <section className="border-border bg-surface w-full max-w-md rounded-[14px] border p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3">
          <span className="bg-primary-soft text-primary flex size-10 items-center justify-center rounded-[10px]">
            <CircleGauge aria-hidden="true" className="size-5" />
          </span>
          <span className="text-foreground text-sm font-semibold tracking-wide">
            {APP_NAME}
          </span>
        </div>

        <div className="mt-10">
          <div className="border-primary/10 bg-primary-soft text-primary inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium">
            <ShieldCheck aria-hidden="true" className="size-3.5" />
            账户安全
          </div>
          <h1 className="text-foreground mt-4 text-3xl font-semibold tracking-tight">
            {session.user.mustChangePassword
              ? "首次登录，请修改密码"
              : "修改密码"}
          </h1>
          <p className="text-muted-foreground mt-3 text-sm leading-6">
            请验证当前密码，然后设置新的登录密码。
          </p>
        </div>

        <ChangePasswordForm
          mode="standalone"
          mustChangePassword={session.user.mustChangePassword}
        />
      </section>
    </main>
  );
}
