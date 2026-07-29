import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  setManagedUserStatus,
  updateManagedUser,
} from "@/server/admin/user-management";
import {
  adminJson,
  requireAdminActorSnapshot,
  userManagementErrorResponse,
} from "@/server/admin/user-management-http";
import {
  managedUserIdSchema,
  patchUserSchema,
} from "@/server/admin/user-management-validation";

type UserRouteContext = {
  params: Promise<{
    userId: string;
  }>;
};

export async function PATCH(request: NextRequest, context: UserRouteContext) {
  if (!isTrustedRequestOrigin(request)) {
    return adminJson({ message: "请求来源无效" }, 403);
  }

  let actor;

  try {
    actor = await requireAdminActorSnapshot();
  } catch (error) {
    return (
      userManagementErrorResponse(error) ??
      adminJson({ message: "认证服务暂时不可用，请稍后重试" }, 503)
    );
  }

  const userId = managedUserIdSchema.safeParse((await context.params).userId);

  if (!userId.success) {
    return adminJson({ message: "用户不存在" }, 404);
  }

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return adminJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = patchUserSchema.safeParse(rawBody);

  if (!parsed.success) {
    return adminJson(
      { message: parsed.error.issues[0]?.message ?? "用户信息不符合要求" },
      400,
    );
  }

  try {
    const requestContext = getRequestContext(request);
    const mutationActor = {
      ...actor,
      ...requestContext,
    };

    if (parsed.data.action === "update-profile") {
      await updateManagedUser(mutationActor, userId.data, parsed.data);
      return adminJson({ message: "用户信息已更新" }, 200);
    }

    const result = await setManagedUserStatus(
      mutationActor,
      userId.data,
      parsed.data,
    );

    return adminJson(
      {
        message:
          result.status === "DISABLED"
            ? "用户已禁用，现有登录会话已撤销"
            : "用户已启用",
      },
      200,
    );
  } catch (error) {
    const knownResponse = userManagementErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Update user request failed");
    return adminJson({ message: "用户操作暂时不可用，请稍后重试" }, 503);
  }
}
