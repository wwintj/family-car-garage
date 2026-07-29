import { type NextRequest } from "next/server";

import { getRequestContext } from "@/server/auth/request-context";
import { isTrustedRequestOrigin } from "@/server/auth/request-origin";
import {
  adminJson,
  requireAdminActorSnapshot,
  userManagementErrorResponse,
} from "@/server/admin/user-management-http";
import { createManagedUser } from "@/server/admin/user-management";
import { createUserSchema } from "@/server/admin/user-management-validation";

export async function POST(request: NextRequest) {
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

  let rawBody: unknown;

  try {
    rawBody = await request.json();
  } catch {
    return adminJson({ message: "请求格式不正确" }, 400);
  }

  const parsed = createUserSchema.safeParse(rawBody);

  if (!parsed.success) {
    return adminJson(
      { message: parsed.error.issues[0]?.message ?? "用户信息不符合要求" },
      400,
    );
  }

  try {
    const context = getRequestContext(request);
    const user = await createManagedUser(
      {
        ...actor,
        ...context,
      },
      parsed.data,
    );

    return adminJson(
      {
        message: "用户创建成功",
        userId: user.id,
      },
      201,
    );
  } catch (error) {
    const knownResponse = userManagementErrorResponse(error);

    if (knownResponse) {
      return knownResponse;
    }

    console.error("Create user request failed");
    return adminJson({ message: "用户创建暂时不可用，请稍后重试" }, 503);
  }
}
