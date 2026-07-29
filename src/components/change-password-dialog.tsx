"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import {
  ChangePasswordForm,
  type ChangePasswordSuccessResult,
} from "@/components/change-password-form";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast-provider";

type ChangePasswordDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ChangePasswordDialog({
  open,
  onOpenChange,
}: ChangePasswordDialogProps) {
  const router = useRouter();
  const toast = useToast();
  const [isPending, setIsPending] = useState(false);

  if (!open) {
    return null;
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!isPending) {
      onOpenChange(nextOpen);
    }
  }

  function handleSuccess(result: ChangePasswordSuccessResult) {
    onOpenChange(false);
    toast.success(result.message || "密码修改成功");
    router.refresh();
  }

  return (
    <Dialog
      description="请验证当前密码，然后设置新的登录密码。"
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open
      title="修改密码"
    >
      <ChangePasswordForm
        mode="dialog"
        onCancel={() => handleOpenChange(false)}
        onPendingChange={setIsPending}
        onSuccess={handleSuccess}
      />
    </Dialog>
  );
}
