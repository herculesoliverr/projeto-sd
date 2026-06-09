import { defineConfig } from 'vitest/config';

// Testes de unidade do front são lógica pura (rótulos, delegationInfo, contrato
// do api.ts com fetch mockado) — não precisam de DOM, então env 'node' basta e
// evita a dependência de jsdom. Componentes React ficam fora deste escopo (§18).
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
});
