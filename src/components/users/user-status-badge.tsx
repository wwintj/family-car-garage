import { getUserStatusLabel } from "@/lib/user-status-labels";
import { cn } from "@/lib/utils";

export function UserStatusBadge({
  isLocked,
  status,
}: {
  isLocked: boolean;
  status: "ACTIVE" | "DISABLED";
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <span
        className={cn(
          "inline-flex rounded-full px-2.5 py-1 text-xs font-medium",
          status === "ACTIVE"
            ? "bg-success-soft text-success"
            : "bg-danger-soft text-danger",
        )}
      >
        {getUserStatusLabel(status)}
      </span>
      {isLocked && status === "ACTIVE" ? (
        <span className="bg-danger-soft text-danger inline-flex rounded-full px-2.5 py-1 text-xs font-medium">
          登录暂时锁定
        </span>
      ) : null}
    </div>
  );
}
