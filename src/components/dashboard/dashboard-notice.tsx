"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useToast } from "@/components/ui/toast-provider";

export function DashboardNotice({ notice }: { notice: string | undefined }) {
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    if (notice !== "users-forbidden") {
      return;
    }

    toast.error("你没有权限访问用户管理");
    router.replace("/dashboard", { scroll: false });
  }, [notice, router, toast]);

  return null;
}
