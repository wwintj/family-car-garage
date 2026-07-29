import "server-only";

import { z } from "zod";

import {
  displayNameSchema,
  passwordSchema,
  usernameSchema,
} from "@/server/auth/validation";

export const manageableRoleSchema = z.enum(["FAMILY_ADMIN", "MEMBER"]);
export const manageableStatusSchema = z.enum(["ACTIVE", "DISABLED"]);

export const createUserSchema = z
  .object({
    username: usernameSchema,
    displayName: displayNameSchema,
    password: passwordSchema,
    confirmPassword: passwordSchema,
    role: manageableRoleSchema,
    status: manageableStatusSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.password !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "两次输入的密码不一致",
      });
    }
  });

export const updateUserProfileSchema = z
  .object({
    action: z.literal("update-profile"),
    displayName: displayNameSchema,
    role: manageableRoleSchema.optional(),
  })
  .strict();

export const setUserStatusSchema = z
  .object({
    action: z.literal("set-status"),
    status: manageableStatusSchema,
  })
  .strict();

export const patchUserSchema = z.discriminatedUnion("action", [
  updateUserProfileSchema,
  setUserStatusSchema,
]);

export const resetUserPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: passwordSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.password !== value.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "两次输入的密码不一致",
      });
    }
  });

export const managedUserIdSchema = z.string().trim().min(1).max(30);

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type PatchUserInput = z.infer<typeof patchUserSchema>;
export type ResetUserPasswordInput = z.infer<typeof resetUserPasswordSchema>;
