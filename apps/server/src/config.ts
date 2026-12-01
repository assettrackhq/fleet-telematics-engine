// ABOUTME: Environment configuration, validated once at startup so a typo fails the boot rather than a request.

import { z } from 'zod';

const seconds = (fallback: number) => z.coerce.number().positive().default(fallback);

const schema = z
  .object({
    DATABASE_URL: z.string().min(1),
    ENGINE_ADMIN_TOKEN: z.string().min(16, 'use at least 16 characters'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    TELEMETRY_BACKEND: z.enum(['postgres', 'clickhouse']).default('postgres'),
    CLICKHOUSE_URL: z.string().url().optional(),
    CLICKHOUSE_DATABASE: z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/)
      .default('fleet_telematics'),
    CLICKHOUSE_USERNAME: z.string().optional(),
    CLICKHOUSE_PASSWORD: z.string().optional(),
    CLICKHOUSE_TTL_DAYS: z.coerce.number().int().positive().default(90),
    SWEEP_INTERVAL_SECONDS: seconds(300),
    CONNECTIVITY_INTERVAL_SECONDS: seconds(60),
    WEBHOOK_POLL_SECONDS: seconds(2),
    /** Keep-alive comment on idle SSE streams. */
    STREAM_KEEPALIVE_SECONDS: seconds(25),
  })
  .refine((env) => env.TELEMETRY_BACKEND !== 'clickhouse' || env.CLICKHOUSE_URL, {
    message: 'CLICKHOUSE_URL is required when TELEMETRY_BACKEND=clickhouse',
    path: ['CLICKHOUSE_URL'],
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
