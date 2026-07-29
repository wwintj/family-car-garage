import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import { resetManagedUserPassword } from "@/server/admin/user-management";
import {
  adminJson,
  requireAdminActorSnapshot,
  userManagementErrorResponse,
} from "@/server/admin/user-management-http";
import {
  managedUserIdSchema,
  resetUserPasswordSchema,
} from "@/server/admin/user-management-validation";

type ResetPasswordRouteContext = {
  params: Promise<{
    userId: string;
  }>;
};

export async function POST(
  request: NextRequest,
  context: ResetPasswordRouteContext,
) {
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

  const parsed = resetUserPasswordSchema.safeParse(rawBody);

  if (!parsed.success) {
    return adminJson(
      { message: parsed.error.issues[0]?.message ?? "密码输入不符合要求" },
      400,
    );
  }

  try {
    const requestContext = getRequestContext(request);

    await resetManagedUserPassword(
      {
        ...actor,
        ...requestContext,
      },
      userId.data,
      parsed.data,
    );

    return adminJson(
      {
        message: "临时密码已重置，该用户下次登录必须修改密码",
      },
      200,
    );
  } catch (error) {
    const knownResponse = userManagementErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Reset user password request failed");
    return adminJson({ message: "密码重置暂时不可用，请稍后重试" }, 503);
  }
}
