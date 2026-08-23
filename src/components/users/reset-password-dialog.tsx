"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import { PasswordInput } from "@/components/users/password-input";
import { readApiMessage } from "@/components/users/user-api";
import type { ControlledDialogProps } from "@/components/users/user-dialog-shared";
import {
  getNewPasswordValidationMessage,
  stripAccidentalBoundaryNewlines,
} from "@/lib/password-policy";
import type { ManagedUserDto } from "@/lib/user-management-types";

export function ResetPasswordDialog({
  onOpenChange,
  open,
  user,
}: ControlledDialogProps & {
  user: ManagedUserDto;
}) {
  const router = useRouter();
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function reportError(message: string) {
    setError(message);
    toast.error(message);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (!isPending) {
      onOpenChange(nextOpen);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    if (!password || !confirmPassword) {
      reportError("请完整填写新临时密码");
      return;
    }

    const passwordValidationMessage =
      getNewPasswordValidationMessage(password) ??
      getNewPasswordValidationMessage(confirmPassword);

    if (passwordValidationMessage) {
      reportError(passwordValidationMessage);
      return;
    }

    if (
      stripAccidentalBoundaryNewlines(password) !==
      stripAccidentalBoundaryNewlines(confirmPassword)
    ) {
      reportError("两次输入的密码不一致");
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(
        `/api/admin/users/${user.id}/reset-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            password,
            confirmPassword,
          }),
        },
      );
      const message = await readApiMessage(response, "操作失败，请稍后重试");

      if (!response.ok) {
        reportError(message);
        return;
      }

      setPassword("");
      setConfirmPassword("");
      onOpenChange(false);
      toast.success("临时密码已重置，该用户下次登录必须修改密码");
      router.refresh();
    } catch {
      reportError("操作失败，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      description="重置后，该用户的所有登录会话会被撤销，并且下次登录必须重新设置密码。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button disabled={isPending} form="reset-password-form" type="submit">
            {isPending ? "正在重置…" : "重置密码"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title={`重置“${user.displayName}”的密码`}
    >
      <form
        className="space-y-5"
        id="reset-password-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <PasswordInput
          autoComplete="new-password"
          data-dialog-initial-focus
          id="reset-password"
          label="新临时密码"
          onChange={(event) => setPassword(event.target.value)}
          required
          value={password}
        />
        <PasswordInput
          autoComplete="new-password"
          id="reset-confirm-password"
          label="确认密码"
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
          value={confirmPassword}
        />
      </form>
    </Dialog>
  );
}
