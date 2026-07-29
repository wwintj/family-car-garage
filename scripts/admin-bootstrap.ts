import "dotenv/config";

import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";

import {
  AuditAction,
  UserRole,
  UserStatus,
} from "../src/generated/prisma/client";
import { appendAuditLog } from "../src/server/auth/audit";
import { hashPassword } from "../src/server/auth/password";
import {
  displayNameSchema,
  passwordSchema,
  usernameSchema,
} from "../src/server/auth/validation";
import {
  isSuperAdminBootstrapBlocked,
  SYSTEM_STATE_ID,
} from "../src/server/auth/bootstrap-state";
import { getPrismaClient } from "../src/server/db/prisma";
import { lockSystemStateRow } from "../src/server/db/row-locks";

let prisma: ReturnType<typeof getPrismaClient> | undefined;

class BootstrapInputError extends Error {}

async function promptHidden(label: string): Promise<string> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new BootstrapInputError("密码必须在交互式终端中输入");
  }

  process.stdout.write(label);
  emitKeypressEvents(process.stdin);
  const wasRaw = process.stdin.isRaw;
  process.stdin.setRawMode(true);
  process.stdin.resume();

  return new Promise<string>((resolve, reject) => {
    let value = "";

    const cleanup = () => {
      process.stdin.off("keypress", onKeypress);
      process.stdin.setRawMode(wasRaw);
      process.stdin.pause();
      process.stdout.write("\n");
    };

    const onKeypress = (
      character: string,
      key: { ctrl?: boolean; meta?: boolean; name?: string },
    ) => {
      if (key.ctrl && key.name === "c") {
        cleanup();
        reject(new BootstrapInputError("初始化已取消"));
        return;
      }

      if (key.name === "return" || key.name === "enter") {
        cleanup();
        resolve(value);
        return;
      }

      if (key.name === "backspace") {
        value = Array.from(value).slice(0, -1).join("");
        return;
      }

      if (!key.ctrl && !key.meta && character) {
        value += character;
      }
    };

    process.stdin.on("keypress", onKeypress);
  });
}

function parseInput<T>(
  result:
    | { success: true; data: T }
    | { success: false; error: { issues: { message: string }[] } },
): T {
  if (!result.success) {
    throw new BootstrapInputError(
      result.error.issues[0]?.message ?? "输入不符合要求",
    );
  }

  return result.data;
}

async function bootstrapSuperAdmin() {
  if (process.argv.length > 2) {
    throw new BootstrapInputError("此命令不接受命令行参数");
  }

  prisma = getPrismaClient();
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const rawUsername = await prompt.question("用户名：");
  const rawDisplayName = await prompt.question("显示名称：");
  prompt.close();

  const password = await promptHidden("密码（输入内容不会显示）：");
  const confirmPassword = await promptHidden("确认密码（输入内容不会显示）：");

  const username = parseInput(usernameSchema.safeParse(rawUsername));
  const displayName = parseInput(displayNameSchema.safeParse(rawDisplayName));
  const validatedPassword = parseInput(passwordSchema.safeParse(password));

  if (
    validatedPassword !== parseInput(passwordSchema.safeParse(confirmPassword))
  ) {
    throw new BootstrapInputError("两次输入的密码不一致");
  }

  const passwordHash = await hashPassword(validatedPassword);

  await prisma.$transaction(
    async (transaction) => {
      await lockSystemStateRow(transaction, SYSTEM_STATE_ID);
      const systemState = await transaction.systemState.findUnique({
        where: { id: SYSTEM_STATE_ID },
        select: {
          superAdminBootstrappedAt: true,
          superAdminUserId: true,
        },
      });

      if (!systemState) {
        throw new BootstrapInputError("系统初始化状态不存在，请检查数据库版本");
      }

      const existingSuperAdmin = await transaction.user.findFirst({
        where: { role: UserRole.SUPER_ADMIN },
        select: { id: true },
      });

      if (
        isSuperAdminBootstrapBlocked(systemState, existingSuperAdmin !== null)
      ) {
        throw new BootstrapInputError("系统已经存在超级管理员，不能重复初始化");
      }

      const user = await transaction.user.create({
        data: {
          username,
          displayName,
          passwordHash,
          role: UserRole.SUPER_ADMIN,
          status: UserStatus.ACTIVE,
          mustChangePassword: true,
        },
      });

      await transaction.systemState.update({
        where: { id: SYSTEM_STATE_ID },
        data: {
          superAdminBootstrappedAt: new Date(),
          superAdminUserId: user.id,
        },
      });
      await appendAuditLog(
        {
          actorUserId: user.id,
          action: AuditAction.SUPER_ADMIN_BOOTSTRAPPED,
          targetType: "User",
          targetId: user.id,
        },
        transaction,
      );
    },
    {
      isolationLevel: "Serializable",
    },
  );

  process.stdout.write(
    `超级管理员 ${username} 已初始化，请在首次登录后修改密码。\n`,
  );
}

async function main() {
  try {
    await bootstrapSuperAdmin();
  } catch (error) {
    const message =
      error instanceof BootstrapInputError
        ? error.message
        : "超级管理员初始化失败，请检查数据库配置和连接状态";
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  } finally {
    if (prisma) {
      await prisma.$disconnect().catch(() => {
        process.stderr.write("数据库连接关闭失败\n");
        process.exitCode = 1;
      });
    }
  }
}

void main();
