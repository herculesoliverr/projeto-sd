import { defineConfig } from 'vitest/config';

/**
 * Config dedicada da camada E2E (§18 / L2). Diferente do `vitest.config.ts`
 * (unidade, sem infra), estes testes batem na API REAL no ar (`E2E_BASE_URL`,
 * default `http://localhost:3000`) + Postgres + Redis. Ver runbook na §18.1.
 *
 * Rodar: `pnpm --filter @ridefleet/api test:e2e` (com a stack no ar).
 * Sem servidor, o `beforeAll` de cada suíte falha rápido com mensagem clara.
 */
export default defineConfig({
  // `socket.io-client` traz um build browser; forçar a condição `node` garante o
  // build correto no ambiente Node do Vitest (defensivo — gotcha comum).
  resolve: { conditions: ['node'] },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/e2e/**/*.e2e-spec.ts'],
    // Rede + banco: timeouts mais folgados que os de unidade.
    testTimeout: 20000,
    hookTimeout: 20000,
    // Mutam uma base compartilhada — serial evita corrida entre arquivos.
    fileParallelism: false,
  },
});
