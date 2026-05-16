import { z } from 'zod';

export const SERVICE_ID = 'ridefleet-client';

export const OVERFLOW_THRESHOLDS = {
  maxPendingRides: 5,
  degradedAverageLatencyMs: 1000,
} as const;

export const QUEUE_NAMES = {
  inbound: 'ride-inbound',
  outbound: 'ride-outbound',
} as const;

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().default(3000),
  SERVICE_ID: z.string().default(SERVICE_ID),
  DATABASE_URL: z
    .string()
    .default('postgresql://ridefleet:ridefleet@localhost:5432/ridefleet'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  CORE_BASE_URL: z.string().url().default('http://localhost:8080'),
});

export type RideFleetEnv = z.infer<typeof envSchema>;

export function parseEnv(
  source: NodeJS.ProcessEnv = process.env,
): RideFleetEnv {
  return envSchema.parse(source);
}
