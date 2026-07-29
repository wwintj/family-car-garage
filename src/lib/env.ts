import "server-only";

import { z } from "zod";

const optionalString = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const serverEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    APP_NAME: z.string().min(1).default("Family Car Garage"),
    APP_URL: z.url().default("http://localhost:3000"),
    DATABASE_URL: z
      .string()
      .min(1, "DATABASE_URL is required")
      .startsWith("mysql://", "DATABASE_URL must use the mysql:// protocol"),
    AUTH_SECRET: z
      .string()
      .min(1, "AUTH_SECRET is required")
      .refine(
        (value) =>
          process.env.NODE_ENV !== "production" ||
          value !== "replace-with-a-long-random-secret",
        "AUTH_SECRET must be replaced in production",
      ),
    UPLOAD_BASE_DIR: z.string().min(1, "UPLOAD_BASE_DIR is required"),
    PRIVATE_UPLOAD_DIR: z.string().min(1, "PRIVATE_UPLOAD_DIR is required"),
    TEMP_UPLOAD_DIR: z.string().min(1, "TEMP_UPLOAD_DIR is required"),
    LOG_DIR: z.string().min(1, "LOG_DIR is required"),
    MAP_PROVIDER: z.literal("amap").default("amap"),
    AMAP_WEB_KEY: optionalString,
    AMAP_SECURITY_CODE: optionalString,
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== "production") {
      return;
    }

    if (!env.AMAP_WEB_KEY) {
      context.addIssue({
        code: "custom",
        path: ["AMAP_WEB_KEY"],
        message: "AMAP_WEB_KEY is required in production",
      });
    }

    if (!env.AMAP_SECURITY_CODE) {
      context.addIssue({
        code: "custom",
        path: ["AMAP_SECURITY_CODE"],
        message: "AMAP_SECURITY_CODE is required in production",
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getServerEnv(): ServerEnv {
  const result = serverEnvSchema.safeParse(process.env);

  if (!result.success) {
    const messages = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");

    throw new Error(`Invalid server environment configuration: ${messages}`);
  }

  return result.data;
}
