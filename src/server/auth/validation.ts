import "server-only";

import { z } from "zod";

import {
  getCredentialPasswordValidationMessage,
  getNewPasswordValidationMessage,
  stripAccidentalBoundaryNewlines,
} from "@/lib/password-policy";

export { stripAccidentalBoundaryNewlines };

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

function createPasswordSchema(
  getValidationMessage: (value: string) => string | null,
) {
  return z
    .string()
    .transform(stripAccidentalBoundaryNewlines)
    .superRefine((value, context) => {
      const message = getValidationMessage(value);

      if (message) {
        context.addIssue({
          code: "custom",
          message,
        });
      }
    });
}

export const credentialPasswordSchema = createPasswordSchema(
  getCredentialPasswordValidationMessage,
);

export const passwordSchema = createPasswordSchema(
  getNewPasswordValidationMessage,
);

export const loginRequestSchema = z
  .object({
    username: usernameSchema,
    password: credentialPasswordSchema,
  })
  .strict();

export const changePasswordRequestSchema = z
  .object({
    currentPassword: credentialPasswordSchema,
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
