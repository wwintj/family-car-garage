import "server-only";

import { z } from "zod";

const DEFAULT_DEVELOPMENT_APP_URL = "http://localhost:3000";
const LOCAL_PRODUCTION_HOSTNAMES = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
]);

const nodeEnvironmentSchema = z
  .enum(["development", "test", "production"])
  .default("development");

const appEnvironmentSchema = z
  .object({
    NODE_ENV: nodeEnvironmentSchema,
    APP_URL: z.string().optional(),
  })
  .transform((environment, context) => {
    const appUrlValue =
      environment.APP_URL ??
      (environment.NODE_ENV === "production"
        ? undefined
        : DEFAULT_DEVELOPMENT_APP_URL);

    if (!appUrlValue) {
      context.addIssue({
        code: "custom",
        path: ["APP_URL"],
        message: "APP_URL is required in production",
      });
      return z.NEVER;
    }

    const urlResult = z.url().safeParse(appUrlValue);

    if (!urlResult.success) {
      context.addIssue({
        code: "custom",
        path: ["APP_URL"],
        message: "APP_URL must be a valid absolute URL",
      });
      return z.NEVER;
    }

    const url = new URL(urlResult.data);

    if (environment.NODE_ENV === "production") {
      if (url.protocol !== "https:") {
        context.addIssue({
          code: "custom",
          path: ["APP_URL"],
          message: "APP_URL must use https in production",
        });
      }

      if (LOCAL_PRODUCTION_HOSTNAMES.has(url.hostname.toLowerCase())) {
        context.addIssue({
          code: "custom",
          path: ["APP_URL"],
          message: "APP_URL must not use a local hostname in production",
        });
      }

      if (url.username || url.password) {
        context.addIssue({
          code: "custom",
          path: ["APP_URL"],
          message: "APP_URL must not contain credentials",
        });
      }

      if (url.search || url.hash) {
        context.addIssue({
          code: "custom",
          path: ["APP_URL"],
          message: "APP_URL must not contain a query or fragment",
        });
      }
    }

    return {
      NODE_ENV: environment.NODE_ENV,
      APP_URL: url.toString(),
      canonicalOrigin: url.origin,
    };
  });

const optionalString = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined);

const serverEnvBaseSchema = z.object({
  NODE_ENV: nodeEnvironmentSchema,
  APP_NAME: z.string().min(1).default("Family Car Garage"),
  APP_URL: z.string().optional(),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .startsWith("mysql://", "DATABASE_URL must use the mysql:// protocol"),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(20).default(5),
  // M13 (R2): see src/server/db/connection-auth.ts.
  DB_RSA_PUBLIC_KEY_PATH: optionalString,
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z.enum(["true", "false"]).default("false"),
  SESSION_COOKIE_NAME: z.literal("fcg_session").default("fcg_session"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  UPLOAD_BASE_DIR: z.string().min(1, "UPLOAD_BASE_DIR is required"),
  PRIVATE_UPLOAD_DIR: z.string().min(1, "PRIVATE_UPLOAD_DIR is required"),
  TEMP_UPLOAD_DIR: z.string().min(1, "TEMP_UPLOAD_DIR is required"),
  LOG_DIR: z.string().min(1, "LOG_DIR is required"),
  MAP_PROVIDER: z.enum(["amap", "none"]).default("amap"),
  AMAP_WEB_KEY: optionalString,
  AMAP_SECURITY_CODE: optionalString,
});

type ServerEnvBase = z.infer<typeof serverEnvBaseSchema>;

export type ServerEnv = Omit<ServerEnvBase, "APP_URL"> & {
  APP_URL: string;
};

export function parseAppEnvironment(input: {
  NODE_ENV?: string;
  APP_URL?: string;
}) {
  return appEnvironmentSchema.parse(input);
}

export function getCanonicalAppOrigin(): string {
  return parseAppEnvironment(process.env).canonicalOrigin;
}

export function getServerEnv(): ServerEnv {
  try {
    const environment = serverEnvBaseSchema.parse(process.env);
    const appEnvironment = parseAppEnvironment(environment);

    return {
      ...environment,
      APP_URL: appEnvironment.APP_URL,
    };
  } catch (error) {
    if (error instanceof z.ZodError) {
      const messages = error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      throw new Error(`Invalid server environment configuration: ${messages}`);
    }

    throw error;
  }
}
