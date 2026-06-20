import { defineConfig } from 'vitest/config';

/**
 * Camada de **integração com o Core** (`docs/specs/CORE_INTEGRATION_TEST_SPEC.md`).
 * Distinta de `vitest.config.ts` (unidade) e `vitest.e2e.config.ts` (nossa API em `:3000`):
 * estes testes batem no **Core** real (`CORE_BASE_URL`, default `http://localhost:8080`)
 * e, nos cenários de federação, também na 2ª instância / mock-partner (ver T-CORE-02).
 *
 * Rodar: `pnpm --filter @ridefleet/api test:integration` (com o Core no ar).
 * Sem Core, o `global-setup` marca `CORE_UP=0` e as suítes se auto-pulam.
 */
export default defineConfig({
  resolve: { conditions: ['node'] },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/integration/**/*.int-spec.ts'],
    globalSetup: ['test/integration/global-setup.ts'],
    // `forks` garante que os workers herdem `process.env.CORE_UP` do global-setup.
    pool: 'forks',
    // Rede + estado compartilhado no Core: timeouts folgados e execução serial.
    testTimeout: 30000,
    hookTimeout: 30000,
    fileParallelism: false,
  },
});
