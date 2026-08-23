import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PASSWORD_MIN_LENGTH } from "@/lib/password-policy";
import { passwordSchema } from "@/server/auth/validation";

const bootstrapScript = path.resolve(
  process.cwd(),
  "scripts/admin-bootstrap.ts",
);

describe("super administrator Bootstrap CLI entrypoint", () => {
  it("loads through tsx without top-level await and rejects arguments first", () => {
    const result = spawnSync(
      process.execPath,
      [
        "--conditions=react-server",
        "--import",
        "tsx",
        bootstrapScript,
        "unexpected-argument",
      ],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: "",
        },
        timeout: 10_000,
      },
    );
    const output = `${result.stdout}${result.stderr}`;

    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr.trim()).toBe("此命令不接受命令行参数");
    expect(output).not.toMatch(/Top-level await|TransformError/);
    expect(output).not.toContain("密码必须在交互式终端中输入");
    expect(output).not.toContain(
      "超级管理员初始化失败，请检查数据库配置和连接状态",
    );
  });

  it("validates both password entries with the shared password schema", () => {
    const source = readFileSync(bootstrapScript, "utf8");

    expect(source).toContain("passwordSchema.safeParse(password)");
    expect(source).toContain("passwordSchema.safeParse(confirmPassword)");
  });

  it("shares the hardened new-password minimum", () => {
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH - 1)).success,
    ).toBe(false);
    expect(
      passwordSchema.safeParse("a".repeat(PASSWORD_MIN_LENGTH)).success,
    ).toBe(true);
  });
});
