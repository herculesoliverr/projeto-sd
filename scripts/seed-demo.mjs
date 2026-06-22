#!/usr/bin/env node
/**
 * Seed de dados para a demo do RideBridge.
 * Cria 3 motoristas e 1 passageiro de demonstração na instância local (api-1).
 * Para api-b: rodar com API_BASE_URL=http://localhost:3001 node scripts/seed-demo.mjs
 */

const API_BASE_URL = process.env.API_BASE_URL ?? 'http://localhost:3000';

async function post(path, body) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`POST ${path} → ${res.status}: ${text}`);
  }
  return res.json();
}

async function main() {
  console.log(`Seeding ${API_BASE_URL}...`);

  const drivers = [
    { name: 'Carlos Eduardo Silva', vehiclePlate: 'ABC-1234' },
    { name: 'Fernanda Lima Santos', vehiclePlate: 'DEF-5678' },
    { name: 'Ricardo Oliveira Neto', vehiclePlate: 'GHI-9012' },
  ];

  for (const driver of drivers) {
    const created = await post('/api/drivers', driver);
    console.log(
      `✓ Motorista criado: ${created.name} (${created.id.slice(0, 8)})`,
    );
  }

  const passenger = await post('/api/passengers', {
    name: 'Passageiro Demo',
    phone: '(11) 99999-0000',
  });
  console.log(
    `✓ Passageiro criado: ${passenger.name} (${passenger.id.slice(0, 8)})`,
  );

  console.log('\nSeed concluído! Ambiente pronto para a demo.');
  console.log(`→ Frontend: http://localhost:5173`);
  console.log(`→ Passageiro para solicitar corridas: ${passenger.id}`);
}

main().catch((err) => {
  console.error('Seed falhou:', err.message);
  process.exit(1);
});
