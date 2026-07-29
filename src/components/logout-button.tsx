"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

export function LogoutButton() {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleLogout() {
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
      });

      if (!response.ok) {
        setError("退出失败，请稍后重试");
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      setError("退出失败，请检查网络后重试");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      {error ? (
        <div
          aria-live="assertive"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          role="status"
        >
          {error}
        </div>
      ) : null}
      <Button
        className="w-full sm:w-auto"
        disabled={isSubmitting}
        onClick={handleLogout}
        variant="outline"
      >
        <LogOut aria-hidden="true" className="size-4" />
        {isSubmitting ? "正在退出…" : "退出登录"}
      </Button>
    </div>
  );
}
