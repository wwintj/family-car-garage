"use client";

import { useState } from "react";
import { UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast-provider";
import { readApiMessage } from "@/components/users/user-api";
import {
  CreateUserDialog,
  EditUserDialog,
  ResetPasswordDialog,
} from "@/components/users/user-dialogs";
import { UserList } from "@/components/users/user-list";
import type { ManagedUserDto } from "@/lib/user-management-types";

export function UserManagement({
  currentUserId,
  initialUsers,
}: {
  currentUserId: string;
  initialUsers: ManagedUserDto[];
}) {
  const router = useRouter();
  const toast = useToast();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<ManagedUserDto | null>(null);
  const [resetUser, setResetUser] = useState<ManagedUserDto | null>(null);
  const [disableUser, setDisableUser] = useState<ManagedUserDto | null>(null);
  const [pendingStatusUserId, setPendingStatusUserId] = useState<string | null>(
    null,
  );

  async function setUserStatus(
    user: ManagedUserDto,
    status: "ACTIVE" | "DISABLED",
  ) {
    if (pendingStatusUserId) {
      return;
    }

    setPendingStatusUserId(user.id);

    try {
      const response = await fetch(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "set-status",
          status,
        }),
      });
      const message = await readApiMessage(response, "操作失败，请稍后重试");

      if (!response.ok) {
        toast.error(message);
        return;
      }

      setDisableUser(null);

      if (message === "用户状态未发生变化") {
        toast.info(message);
      } else {
        toast.success(
          status === "DISABLED"
            ? "用户已禁用，现有登录会话已撤销"
            : "用户已启用",
        );
        router.refresh();
      }
    } catch {
      toast.error("操作失败，请稍后重试");
    } finally {
      setPendingStatusUserId(null);
    }
  }

  function handleStatusAction(user: ManagedUserDto) {
    if (user.status === "ACTIVE") {
      setDisableUser(user);
      return;
    }

    void setUserStatus(user, "ACTIVE");
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight sm:text-3xl">
            用户管理
          </h1>
          <p className="text-muted-foreground mt-2 text-sm leading-6 sm:text-base">
            管理家庭成员的账户、角色和登录状态。
          </p>
        </div>
        <Button
          className="w-full sm:w-auto"
          onClick={() => setIsCreateOpen(true)}
        >
          <UserPlus aria-hidden="true" className="size-4" />
          新增用户
        </Button>
      </header>

      <section aria-label="用户列表" className="mt-8">
        <UserList
          currentUserId={currentUserId}
          onEdit={setEditUser}
          onResetPassword={setResetUser}
          onSetStatus={handleStatusAction}
          pendingStatusUserId={pendingStatusUserId}
          users={initialUsers}
        />
      </section>

      <CreateUserDialog onOpenChange={setIsCreateOpen} open={isCreateOpen} />
      {editUser ? (
        <EditUserDialog
          currentUserId={currentUserId}
          key={editUser.id}
          onOpenChange={(open) => {
            if (!open) {
              setEditUser(null);
            }
          }}
          open
          user={editUser}
        />
      ) : null}
      {resetUser ? (
        <ResetPasswordDialog
          key={resetUser.id}
          onOpenChange={(open) => {
            if (!open) {
              setResetUser(null);
            }
          }}
          open
          user={resetUser}
        />
      ) : null}
      <ConfirmDialog
        confirmLabel="确认禁用"
        description="禁用后，该用户将立即无法登录，现有登录会话也会被撤销。"
        isPending={
          disableUser !== null && pendingStatusUserId === disableUser.id
        }
        onConfirm={() => {
          if (disableUser) {
            void setUserStatus(disableUser, "DISABLED");
          }
        }}
        onOpenChange={(open) => {
          if (!open && !pendingStatusUserId) {
            setDisableUser(null);
          }
        }}
        open={disableUser !== null}
        title={
          disableUser ? `禁用用户“${disableUser.displayName}”？` : "禁用用户？"
        }
        variant="danger"
      />
    </div>
  );
}
