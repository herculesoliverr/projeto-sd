import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

let envFilesLoaded = false;

export const SERVICE_ID = 'group-17';
export const SERVICE_NAME = 'Grupo 17 - Sistemas Distribuídos';
export const SERVICE_CONTACT_EMAIL = 'grupo-17@ufv.br';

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
  SERVICE_NAME: z.string().default(SERVICE_NAME),
  SERVICE_CONTACT_EMAIL: z.string().email().default(SERVICE_CONTACT_EMAIL),
  PUBLIC_SERVICE_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string()
    .default('postgresql://ridefleet:ridefleet@localhost:5432/ridefleet'),
  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().default(6379),
  CORE_BASE_URL: z.string().url().default('http://localhost:8080'),
  CORE_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  // GAP-2: polling leve do desfecho de uma corrida de SAÍDA via
  // `GET /rides/{uuid}/status`. Janela = ATTEMPTS × INTERVAL_MS; o default
  // (10 × 1500ms = 15s) cobre confortavelmente o `auctionTimeoutSeconds` (10s),
  // garantindo a captura do vencedor (`assignedServiceId`). INTERVAL_MS aceita 0
  // (testes) — por isso `nonnegative`, não `positive`.
  CORE_STATUS_POLL_ATTEMPTS: z.coerce.number().int().positive().default(10),
  CORE_STATUS_POLL_INTERVAL_MS: z.coerce
    .number()
    .int()
    .nonnegative()
    .default(1500),
});

export type RideFleetEnv = z.infer<typeof envSchema>;

function cleanEnvValue(value: string) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function loadEnvFiles() {
  if (envFilesLoaded) {
    return;
  }
  envFilesLoaded = true;

  const protectedKeys = new Set(Object.keys(process.env));
  const cwd = process.cwd();
  const candidates = [
    resolve(cwd, '../../.env'),
    resolve(cwd, '../.env'),
    resolve(cwd, '.env'),
  ];
  const loaded = new Set<string>();

  for (const file of candidates) {
    if (loaded.has(file) || !existsSync(file)) {
      continue;
    }
    loaded.add(file);

    for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim().replace(/^export\s+/, '');
      if (!line || line.startsWith('#')) {
        continue;
      }

      const separator = line.indexOf('=');
      if (separator === -1) {
        continue;
      }

      const key = line.slice(0, separator).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || protectedKeys.has(key)) {
        continue;
      }

      process.env[key] = cleanEnvValue(line.slice(separator + 1));
    }
  }
}

export function parseEnv(
  source: NodeJS.ProcessEnv = process.env,
): RideFleetEnv {
  if (source === process.env) {
    loadEnvFiles();
  }
  return envSchema.parse(source);
}
