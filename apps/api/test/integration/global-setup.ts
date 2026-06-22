import { coreUp, CORE_BASE_URL } from './core-helpers';

/**
 * Global setup da suíte de integração com o Core. Roda no processo principal
 * ANTES dos workers (pool `forks`), então `process.env.CORE_UP` é herdado por eles.
 * As suítes usam `describe.skipIf(process.env.CORE_UP !== '1')` para PULAR limpo
 * (verde) quando o Core não está no ar — em vez de falhar de forma confusa.
 */
export default async function setup(): Promise<void> {
  const up = await coreUp();
  process.env.CORE_UP = up ? '1' : '0';
  if (up) {
    console.log(
      `[integration] Core OK em ${CORE_BASE_URL} — rodando *.int-spec.ts`,
    );
  } else {
    console.warn(
      `[integration] Core indisponível em ${CORE_BASE_URL} — *.int-spec.ts serão PULADOS.\n` +
        `  Suba: cd ../ridefleet-core && docker compose -f infra/docker-compose.core.yml up -d --build`,
    );
  }
}
