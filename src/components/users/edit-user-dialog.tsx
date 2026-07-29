"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast-provider";
import { readApiMessage } from "@/components/users/user-api";
import {
  FieldLabel,
  type ControlledDialogProps,
} from "@/components/users/user-dialog-shared";
import type { ManagedUserDto } from "@/lib/user-management-types";
import { getRoleLabel } from "@/lib/role-labels";

export function EditUserDialog({
  currentUserId,
  onOpenChange,
  open,
  user,
}: ControlledDialogProps & {
  currentUserId: string;
  user: ManagedUserDto;
}) {
  const router = useRouter();
  const toast = useToast();
  const [displayName, setDisplayName] = useState(user.displayName);
  const [role, setRole] = useState<"FAMILY_ADMIN" | "MEMBER">(
    user.role === "FAMILY_ADMIN" ? "FAMILY_ADMIN" : "MEMBER",
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const isCurrentSuperAdmin =
    user.id === currentUserId && user.role === "SUPER_ADMIN";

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

    if (!displayName.trim()) {
      reportError("显示名称不能为空");
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "update-profile",
          displayName,
          ...(isCurrentSuperAdmin ? {} : { role }),
        }),
      });
      const message = await readApiMessage(response, "操作失败，请稍后重试");

      if (!response.ok) {
        reportError(message);
        return;
      }

      onOpenChange(false);

      if (message === "用户信息未发生变化") {
        toast.info(message);
      } else {
        toast.success("用户信息已更新");
        router.refresh();
      }
    } catch {
      reportError("操作失败，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      description="用户名创建后不可修改。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button disabled={isPending} form="edit-user-form" type="submit">
            {isPending ? "正在保存…" : "保存修改"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title={isCurrentSuperAdmin ? "编辑资料" : "编辑用户"}
    >
      <form className="space-y-5" id="edit-user-form" onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="space-y-2">
          <FieldLabel htmlFor="edit-username">用户名</FieldLabel>
          <Input
            aria-readonly="true"
            id="edit-username"
            readOnly
            value={user.username}
          />
        </div>
        <div className="space-y-2">
          <FieldLabel htmlFor="edit-display-name">显示名称</FieldLabel>
          <Input
            data-dialog-initial-focus
            id="edit-display-name"
            maxLength={100}
            onChange={(event) => setDisplayName(event.target.value)}
            required
            value={displayName}
          />
        </div>
        {isCurrentSuperAdmin ? (
          <div className="space-y-2">
            <p className="text-foreground text-sm font-medium">角色</p>
            <p className="border-border bg-surface-soft text-muted-foreground rounded-lg border px-3 py-2.5 text-sm">
              {getRoleLabel(user.role)}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <FieldLabel htmlFor="edit-role">角色</FieldLabel>
            <Select
              id="edit-role"
              onChange={(event) =>
                setRole(event.target.value as "FAMILY_ADMIN" | "MEMBER")
              }
              required
              value={role}
            >
              <option value="MEMBER">家庭成员</option>
              <option value="FAMILY_ADMIN">家庭管理员</option>
            </Select>
          </div>
        )}
      </form>
    </Dialog>
  );
}
