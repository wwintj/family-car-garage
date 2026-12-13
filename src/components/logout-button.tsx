"use client";

import { useState } from "react";
import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";

import { clearDeviceStateBeforeLogout } from "@/components/pwa/pwa-client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast-provider";

export function LogoutButton({ className }: { className?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleLogout() {
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);

    try {
      // M12: stop this device's push and clear PWA caches first.
      await clearDeviceStateBeforeLogout();
      const response = await fetch("/api/auth/logout", {
        method: "POST",
      });

      if (!response.ok) {
        toast.error("退出失败，请稍后重试");
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch {
      toast.error("退出失败，请检查网络后重试");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Button
      className={className ?? "w-full sm:w-auto"}
      disabled={isSubmitting}
      onClick={handleLogout}
      variant="outline"
    >
      <LogOut aria-hidden="true" className="size-4" />
      {isSubmitting ? "正在退出…" : "退出登录"}
    </Button>
  );
}
