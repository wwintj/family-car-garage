"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { useToast } from "@/components/ui/toast-provider";
import { PasswordInput } from "@/components/users/password-input";
import { readApiMessage } from "@/components/users/user-api";
import {
  FieldLabel,
  type ControlledDialogProps,
} from "@/components/users/user-dialog-shared";
import {
  getNewPasswordValidationMessage,
  stripAccidentalBoundaryNewlines,
} from "@/lib/password-policy";

const initialCreateForm: {
  username: string;
  displayName: string;
  password: string;
  confirmPassword: string;
  role: "MEMBER" | "FAMILY_ADMIN";
  status: "ACTIVE" | "DISABLED";
} = {
  username: "",
  displayName: "",
  password: "",
  confirmPassword: "",
  role: "MEMBER",
  status: "ACTIVE",
};

export function CreateUserDialog({
  open,
  onOpenChange,
}: ControlledDialogProps) {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState(initialCreateForm);
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function reportError(message: string) {
    setError(message);
    toast.error(message);
  }

  function handleOpenChange(nextOpen: boolean) {
    if (isPending) {
      return;
    }

    if (!nextOpen) {
      setError(null);
    }

    onOpenChange(nextOpen);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    if (
      !form.username.trim() ||
      !form.displayName.trim() ||
      !form.password ||
      !form.confirmPassword
    ) {
      reportError("请完整填写用户信息");
      return;
    }

    const passwordValidationMessage =
      getNewPasswordValidationMessage(form.password) ??
      getNewPasswordValidationMessage(form.confirmPassword);

    if (passwordValidationMessage) {
      reportError(passwordValidationMessage);
      return;
    }

    if (
      stripAccidentalBoundaryNewlines(form.password) !==
      stripAccidentalBoundaryNewlines(form.confirmPassword)
    ) {
      reportError("两次输入的密码不一致");
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(form),
      });
      const message = await readApiMessage(response, "操作失败，请稍后重试");

      if (!response.ok) {
        reportError(message);
        return;
      }

      setForm(initialCreateForm);
      onOpenChange(false);
      toast.success("用户创建成功");
      router.refresh();
    } catch {
      reportError("操作失败，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      description="创建家庭管理员或家庭成员账户。首次登录时必须修改初始密码。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button disabled={isPending} form="create-user-form" type="submit">
            {isPending ? "正在创建…" : "创建用户"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="新增用户"
    >
      <form className="space-y-5" id="create-user-form" onSubmit={handleSubmit}>
        {error ? <InlineAlert message={error} variant="error" /> : null}
        <div className="space-y-2">
          <FieldLabel htmlFor="create-username">用户名</FieldLabel>
          <Input
            autoComplete="off"
            data-dialog-initial-focus
            id="create-username"
            maxLength={32}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                username: event.target.value,
              }))
            }
            required
            value={form.username}
          />
        </div>
        <div className="space-y-2">
          <FieldLabel htmlFor="create-display-name">显示名称</FieldLabel>
          <Input
            id="create-display-name"
            maxLength={100}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                displayName: event.target.value,
              }))
            }
            required
            value={form.displayName}
          />
        </div>
        <PasswordInput
          autoComplete="new-password"
          id="create-password"
          label="初始密码"
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              password: event.target.value,
            }))
          }
          required
          value={form.password}
        />
        <PasswordInput
          autoComplete="new-password"
          id="create-confirm-password"
          label="确认密码"
          onChange={(event) =>
            setForm((current) => ({
              ...current,
              confirmPassword: event.target.value,
            }))
          }
          required
          value={form.confirmPassword}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <FieldLabel htmlFor="create-role">角色</FieldLabel>
            <Select
              id="create-role"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  role: event.target.value as "FAMILY_ADMIN" | "MEMBER",
                }))
              }
              required
              value={form.role}
            >
              <option value="MEMBER">家庭成员</option>
              <option value="FAMILY_ADMIN">家庭管理员</option>
            </Select>
          </div>
          <div className="space-y-2">
            <FieldLabel htmlFor="create-status">状态</FieldLabel>
            <Select
              id="create-status"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  status: event.target.value as "ACTIVE" | "DISABLED",
                }))
              }
              required
              value={form.status}
            >
              <option value="ACTIVE">正常</option>
              <option value="DISABLED">已禁用</option>
            </Select>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
