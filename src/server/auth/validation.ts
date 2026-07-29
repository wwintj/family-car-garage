import "server-only";

import { z } from "zod";

import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MIN_LENGTH_MESSAGE,
} from "@/lib/password-policy";

export const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export const usernameSchema = z
  .string()
  .transform(normalizeUsername)
  .pipe(
    z
      .string()
      .min(3, "用户名长度必须为 3 至 32 个字符")
      .max(32, "用户名长度必须为 3 至 32 个字符")
      .regex(
        USERNAME_PATTERN,
        "用户名只能包含英文字母、数字、下划线、点和短横线",
      ),
  );

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "显示名称不能为空")
  .max(100, "显示名称不能超过 100 个字符");

export function stripAccidentalBoundaryNewlines(value: string): string {
  return value.replace(/^[\r\n]+|[\r\n]+$/g, "");
}

export const passwordSchema = z
  .string()
  .transform(stripAccidentalBoundaryNewlines)
  .superRefine((value, context) => {
    const length = Array.from(value).length;

    if (length < PASSWORD_MIN_LENGTH) {
      context.addIssue({
        code: "custom",
        message: PASSWORD_MIN_LENGTH_MESSAGE,
      });
    }

    if (length > PASSWORD_MAX_LENGTH) {
      context.addIssue({
        code: "custom",
        message: `密码不能超过 ${PASSWORD_MAX_LENGTH} 个字符`,
      });
    }

    if (value.trim().length === 0) {
      context.addIssue({
        code: "custom",
        message: "密码不能只包含空白字符",
      });
    }
  });

export const loginRequestSchema = z
  .object({
    username: usernameSchema,
    password: passwordSchema,
  })
  .strict();

export const changePasswordRequestSchema = z
  .object({
    currentPassword: passwordSchema,
    newPassword: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.newPassword !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "两次输入的新密码不一致",
      });
    }
  });
