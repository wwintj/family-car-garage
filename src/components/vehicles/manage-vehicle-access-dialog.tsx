"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { InlineAlert } from "@/components/ui/inline-alert";
import { useToast } from "@/components/ui/toast-provider";
import { readVehicleApiMessage } from "@/components/vehicles/vehicle-api";
import { getRoleLabel } from "@/lib/role-labels";
import type { VehicleAccessUserDto } from "@/lib/vehicle-types";
import { getUserStatusLabel } from "@/lib/user-status-labels";

export function ManageVehicleAccessDialog({
  onOpenChange,
  open,
  users,
  vehicleId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  users: VehicleAccessUserDto[];
  vehicleId: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [selectedUserIds, setSelectedUserIds] = useState(
    () =>
      new Set(users.filter((user) => user.hasAccess).map((user) => user.id)),
  );
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  function handleOpenChange(nextOpen: boolean) {
    if (!isPending) {
      onOpenChange(nextOpen);
    }
  }

  function toggleUser(userId: string) {
    setSelectedUserIds((current) => {
      const next = new Set(current);

      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }

      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isPending) {
      return;
    }

    setError(null);
    setIsPending(true);

    try {
      const response = await fetch(`/api/admin/vehicles/${vehicleId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "set-access",
          userIds: [...selectedUserIds].sort(),
        }),
      });
      const message = await readVehicleApiMessage(
        response,
        "车辆授权更新暂时不可用，请稍后重试",
      );

      if (!response.ok) {
        setError(message);
        return;
      }

      onOpenChange(false);

      if (message === "车辆授权未发生变化") {
        toast.info(message);
      } else {
        toast.success("车辆授权已更新");
        router.refresh();
      }
    } catch {
      setError("车辆授权更新暂时不可用，请稍后重试");
    } finally {
      setIsPending(false);
    }
  }

  return (
    <Dialog
      className="max-w-2xl"
      description="选择可以查看这辆车的家庭管理员和家庭成员。超级管理员无需授权。"
      footer={
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
            variant="outline"
          >
            取消
          </Button>
          <Button
            disabled={isPending}
            form="manage-vehicle-access-form"
            type="submit"
          >
            {isPending ? "正在保存…" : "保存授权"}
          </Button>
        </div>
      }
      isPending={isPending}
      onOpenChange={handleOpenChange}
      open={open}
      title="管理车辆授权"
    >
      <form
        className="space-y-5"
        id="manage-vehicle-access-form"
        onSubmit={handleSubmit}
      >
        {error ? <InlineAlert message={error} variant="error" /> : null}
        {users.length === 0 ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-5 text-sm">
            当前没有可授权的非超级管理员用户。
          </p>
        ) : (
          <div className="divide-border overflow-hidden rounded-xl border">
            {users.map((user, index) => (
              <label
                className="hover:bg-surface-soft flex cursor-pointer items-start gap-3 px-4 py-3"
                key={user.id}
              >
                <input
                  checked={selectedUserIds.has(user.id)}
                  className="accent-primary mt-1 size-4 shrink-0"
                  data-dialog-initial-focus={index === 0 ? "" : undefined}
                  disabled={isPending}
                  onChange={() => toggleUser(user.id)}
                  type="checkbox"
                />
                <span className="min-w-0">
                  <span className="text-foreground block font-medium break-words">
                    {user.displayName}
                  </span>
                  <span className="text-muted-foreground mt-0.5 block text-sm break-all">
                    @{user.username} · {getRoleLabel(user.role)} ·{" "}
                    {getUserStatusLabel(user.status)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
      </form>
    </Dialog>
  );
}
