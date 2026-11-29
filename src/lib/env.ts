import { z } from "zod";

/**
 * Validated server environment. Importing this module fails fast with a
 * readable error when a required variable is missing, instead of letting the
 * app boot and fail on the first API call.
 */
const serverEnvSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),

  /** blink-server origin, e.g. https://api.blink.example (no trailing slash). */
  BLINK_API_URL: z
    .string()
    .url("BLINK_API_URL must be a full URL, e.g. http://localhost:3000"),

  NEXT_PUBLIC_SITE_URL: z
    .string()
    .url("NEXT_PUBLIC_SITE_URL must be a full URL, e.g. https://pos.example.com")
    .default("http://localhost:3100"),

  // Legacy, only read by the not-yet-ported Genkit flows. AI moves to blink-server.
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

/** @deprecated legacy Genkit flows only; removed with them. */
export const isAiConfigured = Boolean(env.GEMINI_API_KEY);
