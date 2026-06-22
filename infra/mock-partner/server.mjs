// Mock-partner — parceiro de federação mínimo para os testes de integração com o Core.
// (ver docs/specs/CORE_INTEGRATION_TEST_SPEC.md §5 e T-CORE-02)
//
// Implementa SÓ os dois callbacks que o Core chama via scatter HTTP:
//   POST /rides/incoming        → propõe (200) ou passa (204) conforme MODE
//   POST /rides/{uuid}/assigned → reconhece (200)
// e um GET /health. Self-registra no Core no boot (com retry) para virar
// "elegível" no leilão. É um STUB de leilão: não dirige a saga — para o caminho
// feliz completo use a 2ª instância real do RideBridge (api-b). Use o mock para
// cenários adversariais controlados (determinismo, timeout, crash→compensação).
//
// Comportamentos (env MODE):
//   accept (default) → 200 {estimatedEta:ETA, estimatedPrice:PRICE, logicalTimestamp}
//   pass             → 204 (declina, sem punição)
//   slow             → espera SLEEP_MS (estoura o auctionDeadline) e então 200
//   crash-after-win  → propõe normal; em /assigned responde 200 e NÃO faz mais
//                      nada (lock expira → Core compensa e re-leiloa)
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 8080);
const MODE = process.env.MODE ?? 'accept';
const PRICE = Number(process.env.PRICE ?? 20);
const ETA = Number(process.env.ETA ?? 200);
const SLEEP_MS = Number(process.env.SLEEP_MS ?? 15000);
const GROUP_ID = process.env.GROUP_ID ?? 'mock-partner';
const GROUP_NAME = process.env.GROUP_NAME ?? `Mock Partner (${MODE})`;
const PUBLIC_SERVICE_URL =
  process.env.PUBLIC_SERVICE_URL ?? `http://${GROUP_ID}:${PORT}`;
const CORE_BASE_URL = process.env.CORE_BASE_URL ?? 'http://core:8080';

let lamport = 0;
const tick = () => ++lamport;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(`[mock:${GROUP_ID}:${MODE}]`, ...a);

function send(res, status, body) {
  if (body === undefined) {
    res.writeHead(status);
    return res.end();
  }
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => (d += c));
    req.on('end', () => {
      try {
        resolve(d ? JSON.parse(d) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const { method, url } = req;

  if (method === 'GET' && url === '/health') {
    return send(res, 200, { status: 'ok', groupId: GROUP_ID, mode: MODE });
  }

  if (method === 'POST' && url === '/rides/incoming') {
    const body = await readBody(req);
    if (body.logicalTimestamp != null) {
      lamport = Math.max(lamport, Number(body.logicalTimestamp) || 0);
    }
    log(
      `incoming auction ride=${body.rideUuid ?? body.rideId ?? '?'} origin=${body.originServiceId ?? '?'}`,
    );
    if (MODE === 'pass') return send(res, 204);
    if (MODE === 'slow') await delay(SLEEP_MS);
    return send(res, 200, {
      estimatedEta: ETA,
      estimatedPrice: PRICE,
      logicalTimestamp: tick(),
    });
  }

  const assigned = method === 'POST' && /^\/rides\/[^/]+\/assigned$/.test(url);
  if (assigned) {
    const rideUuid = url.split('/')[2];
    const body = await readBody(req);
    if (body.logicalTimestamp != null) {
      lamport = Math.max(lamport, Number(body.logicalTimestamp) || 0);
    }
    if (MODE === 'crash-after-win') {
      log(
        `won ride ${rideUuid} mas MODE=crash-after-win → não dirige a saga (lock vai expirar)`,
      );
      return send(res, 200, { status: 'accepted-then-crash' });
    }
    log(`assigned ride ${rideUuid} (ack — stub não dirige a saga)`);
    return send(res, 200, { status: 'accepted' });
  }

  send(res, 404, { error: 'not_found', path: url });
});

async function registerWithCore(attempt = 1) {
  try {
    const res = await fetch(`${CORE_BASE_URL}/api/v1/groups/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        groupId: GROUP_ID,
        groupName: GROUP_NAME,
        serviceUrl: PUBLIC_SERVICE_URL,
        contactEmail: `${GROUP_ID}@ufv.br`,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    log(
      `registrado no Core como ${GROUP_ID} (serviceUrl=${PUBLIC_SERVICE_URL})`,
    );
  } catch (err) {
    if (attempt >= 15) {
      log(
        `falha ao registrar no Core após ${attempt} tentativas: ${err.message} (seguindo mesmo assim)`,
      );
      return;
    }
    await delay(2000);
    return registerWithCore(attempt + 1);
  }
}

server.listen(PORT, () => {
  log(`ouvindo em :${PORT} (CORE_BASE_URL=${CORE_BASE_URL})`);
  registerWithCore();
});
