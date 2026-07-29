"use client";

import type { ManagedUserDto } from "@/lib/user-management-types";
import { getRoleLabel } from "@/lib/role-labels";

import { Button } from "@/components/ui/button";
import { UserStatusBadge } from "@/components/users/user-status-badge";

type UserListProps = {
  users: ManagedUserDto[];
  currentUserId: string;
  pendingStatusUserId: string | null;
  onEdit: (user: ManagedUserDto) => void;
  onResetPassword: (user: ManagedUserDto) => void;
  onSetStatus: (user: ManagedUserDto) => void;
};

function UserActions({
  currentUserId,
  onEdit,
  onResetPassword,
  onSetStatus,
  pendingStatusUserId,
  user,
}: Omit<UserListProps, "users"> & {
  user: ManagedUserDto;
}) {
  const isCurrentUser = user.id === currentUserId;

  if (user.role === "SUPER_ADMIN" && !isCurrentUser) {
    return null;
  }

  if (isCurrentUser) {
    return (
      <Button onClick={() => onEdit(user)} size="default" variant="outline">
        编辑资料
      </Button>
    );
  }

  const isStatusPending = pendingStatusUserId === user.id;

  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => onEdit(user)} variant="outline">
        编辑
      </Button>
      <Button onClick={() => onResetPassword(user)} variant="outline">
        重置密码
      </Button>
      <Button
        disabled={isStatusPending}
        onClick={() => onSetStatus(user)}
        variant={user.status === "ACTIVE" ? "danger" : "outline"}
      >
        {isStatusPending
          ? "处理中…"
          : user.status === "ACTIVE"
            ? "禁用"
            : "启用"}
      </Button>
    </div>
  );
}

export function UserList(props: UserListProps) {
  if (props.users.length === 0) {
    return (
      <div className="border-border bg-surface rounded-xl border px-6 py-12 text-center shadow-sm">
        <h2 className="text-foreground font-semibold">暂无用户</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          当前还没有可管理的家庭成员账户。
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="border-border bg-surface hidden overflow-x-auto rounded-xl border shadow-sm md:block">
        <table className="w-full min-w-[920px] border-collapse text-left text-sm">
          <thead className="bg-surface-soft text-muted-foreground">
            <tr>
              {[
                "用户",
                "角色",
                "状态",
                "首次改密",
                "创建时间",
                "最后登录",
                "操作",
              ].map((heading) => (
                <th className="px-4 py-3 font-medium" key={heading}>
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {props.users.map((user) => (
              <tr className="align-top" key={user.id}>
                {[
                  <div className="min-w-0" key="user">
                    <p className="text-foreground max-w-48 truncate font-medium">
                      {user.displayName}
                    </p>
                    <p className="text-muted-foreground max-w-48 truncate">
                      @{user.username}
                    </p>
                  </div>,
                  <span key="role">{getRoleLabel(user.role)}</span>,
                  <UserStatusBadge
                    isLocked={user.isLocked}
                    key="status"
                    status={user.status}
                  />,
                  <span key="password">
                    {user.mustChangePassword ? "需要" : "已完成"}
                  </span>,
                  <span className="whitespace-nowrap" key="created">
                    {user.createdAt}
                  </span>,
                  <span className="whitespace-nowrap" key="lastLogin">
                    {user.lastLoginAt}
                  </span>,
                  <UserActions {...props} key="actions" user={user} />,
                ].map((content, index) => (
                  <td className="px-4 py-4" key={index}>
                    {content}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-4 md:hidden">
        {props.users.map((user) => (
          <article
            className="border-border bg-surface min-w-0 rounded-xl border p-5 shadow-sm"
            key={user.id}
          >
            <div className="space-y-4">
              <div>
                <p className="text-foreground font-semibold break-words">
                  {user.displayName}
                </p>
                <p className="text-muted-foreground text-sm break-all">
                  @{user.username}
                </p>
              </div>
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
                {[
                  ["角色", getRoleLabel(user.role)],
                  ["状态", null],
                  ["首次改密", user.mustChangePassword ? "需要" : "已完成"],
                  ["创建时间", user.createdAt],
                  ["最后登录", user.lastLoginAt],
                ].map(([label, value]) => (
                  <div className="contents" key={label}>
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-foreground min-w-0 break-words">
                      {label === "状态" ? (
                        <UserStatusBadge
                          isLocked={user.isLocked}
                          status={user.status}
                        />
                      ) : (
                        value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
              <UserActions {...props} user={user} />
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
