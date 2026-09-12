import { z } from "zod";

/**
 * Validated server environment.
 *
 * Importing this module fails fast with a readable error when a required
 * variable is missing or obviously wrong, instead of letting the app boot and
 * misbehave later. In particular, an unset `JWT_SECRET` used to make
 * `jwt.verify` throw on every request, which the auth code swallowed and
 * reported as "not logged in".
 */
const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),

  JWT_SECRET: z
    .string()
    .min(
      32,
      "JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48"
    ),

  NEXT_PUBLIC_SITE_URL: z
    .string()
    .url("NEXT_PUBLIC_SITE_URL must be a full URL, e.g. https://pos.example.com")
    .default("http://localhost:3000"),

  // Email is optional in development so the app can run without an SMTP
  // server; `isEmailConfigured` below tells the callers what they can use.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().email().optional(),

  GEMINI_API_KEY: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

function loadEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    throw new Error(
      `Invalid environment configuration:\n${details}\n\n` +
        `Copy .env.example to .env and fill in the missing values.`
    );
  }

  return parsed.data;
}

export const env = loadEnv();

/** True when enough SMTP settings are present to actually send mail. */
export const isEmailConfigured =
  Boolean(env.SMTP_HOST) && Boolean(env.SMTP_PORT) && Boolean(env.EMAIL_FROM);

/** True when the Genkit AI flows can run. */
export const isAiConfigured = Boolean(env.GEMINI_API_KEY);
