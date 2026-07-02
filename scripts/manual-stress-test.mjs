import { mkdir, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const key = process.argv[i];
  const value = process.argv[i + 1];
  if (key.startsWith('--')) {
    args.set(
      key.slice(2),
      value?.startsWith('--') ? 'true' : (value ?? 'true'),
    );
    if (value && !value.startsWith('--')) i += 1;
  }
}

const apiBaseUrl = args.get('api') ?? 'http://localhost:3200';
const coreBaseUrl = args.get('core') ?? 'http://localhost:8080';
const totalRides = Number(args.get('rides') ?? 100);
const concurrency = Number(
  args.get('concurrency') ?? Math.min(totalRides, 100),
);
const observeSeconds = Number(args.get('observe-seconds') ?? 45);
const forceNoDrivers = args.get('force-no-drivers') === 'true';
const outDir = args.get('out-dir') ?? 'artifacts';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(method, url, body) {
  const started = performance.now();
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let parsed = text;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  return {
    status: response.status,
    ok: response.ok,
    body: parsed,
    latencyMs: Math.round(performance.now() - started),
  };
}

async function safeText(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.text() : '';
  } catch {
    return '';
  }
}

function metricValue(metrics, name, labelName, labelValue) {
  for (const line of metrics.split('\n')) {
    if (!line.startsWith(name)) continue;
    if (labelName && !line.includes(`${labelName}="${labelValue}"`)) continue;
    const parts = line.trim().split(/\s+/);
    const value = Number(parts.at(-1));
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

function groupBy(items, key) {
  const grouped = {};
  for (const item of items) {
    const value = item[key] ?? 'UNKNOWN';
    grouped[value] = (grouped[value] ?? 0) + 1;
  }
  return grouped;
}

async function runPool(total, limit, worker) {
  const results = new Array(total);
  let nextIndex = 0;

  async function consume() {
    while (nextIndex < total) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(index);
      if ((index + 1) % 1000 === 0) {
        console.log(`Progresso: ${index + 1}/${total}`);
      }
    }
  }

  const workers = Array.from({ length: Math.min(limit, total) }, () =>
    consume(),
  );
  await Promise.all(workers);
  return results;
}

function percentile(sortedNumbers, ratio) {
  if (sortedNumbers.length === 0) return 0;
  const index = Math.min(
    Math.ceil(sortedNumbers.length * ratio) - 1,
    sortedNumbers.length - 1,
  );
  return sortedNumbers[index];
}

async function main() {
  const startedAt = new Date();
  const runId = startedAt
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\..+/, '')
    .replace('T', '-');
  await mkdir(outDir, { recursive: true });

  console.log('== RideFleet manual stress test ==');
  console.log(`API:  ${apiBaseUrl}`);
  console.log(`Core: ${coreBaseUrl}`);
  console.log(`Rides concorrentes: ${totalRides}`);
  console.log(`Concorrencia real: ${concurrency}`);

  const healthBefore = (await request('GET', `${apiBaseUrl}/health`)).body;
  const driversBefore = (await request('GET', `${apiBaseUrl}/api/drivers`))
    .body;

  if (forceNoDrivers && Array.isArray(driversBefore)) {
    for (const driver of driversBefore) {
      if (driver.availability === 'AVAILABLE') {
        await request(
          'PATCH',
          `${apiBaseUrl}/api/drivers/${driver.id}/availability`,
          {
            availability: 'OFFLINE',
          },
        );
      }
    }
  }

  const driversAfterSetup = (await request('GET', `${apiBaseUrl}/api/drivers`))
    .body;
  const availableDrivers = Array.isArray(driversAfterSetup)
    ? driversAfterSetup.filter((driver) => driver.availability === 'AVAILABLE')
        .length
    : -1;

  const statsBefore = (await request('GET', `${apiBaseUrl}/api/rides/stats`))
    .body;
  const metricsBefore = await safeText(`${apiBaseUrl}/metrics`);
  const coreMetricsBefore = await safeText(`${coreBaseUrl}/metrics`);
  const delegatedMetricBefore = metricValue(
    metricsBefore,
    'ridefleet_rides_total',
    'type',
    'delegated_out',
  );
  const coreAcceptedBefore = metricValue(
    coreMetricsBefore,
    'ridefleet_rides_local_total',
  );

  const passenger = await request('POST', `${apiBaseUrl}/api/passengers`, {
    name: `Stress Pax ${runId}`,
    phone: '34999990000',
  });
  if (!passenger.ok || !passenger.body?.id) {
    throw new Error(
      `Nao foi possivel criar passageiro: HTTP ${passenger.status}`,
    );
  }

  console.log(`Passageiro do teste: ${passenger.body.id}`);
  console.log(`Disparando ${totalRides} corridas em paralelo...`);

  const fireStarted = performance.now();
  const results = await runPool(totalRides, concurrency, async (index) => {
    try {
      const response = await request('POST', `${apiBaseUrl}/api/rides`, {
        passengerId: passenger.body.id,
        origin: {
          label: `Origem stress ${index + 1}`,
          lat: -19.2045,
          lng: -46.2366,
        },
        destination: {
          label: `Destino stress ${index + 1}`,
          lat: -19.1906,
          lng: -46.2454,
        },
      });
      return {
        ok: response.ok,
        httpStatus: response.status,
        rideId: response.body?.id ?? null,
        status: response.body?.status ?? null,
        latencyMs: response.latencyMs,
        error: response.ok ? null : JSON.stringify(response.body),
      };
    } catch (error) {
      return {
        ok: false,
        httpStatus: 0,
        rideId: null,
        status: null,
        latencyMs: 0,
        error: error.message,
      };
    }
  });
  const fireMs = Math.round(performance.now() - fireStarted);

  console.log(`Observando drain/fila por ${observeSeconds}s...`);
  await sleep(observeSeconds * 1000);

  const healthAfter = (await request('GET', `${apiBaseUrl}/health`)).body;
  const statsAfter = (await request('GET', `${apiBaseUrl}/api/rides/stats`))
    .body;
  const ridesAfter = (await request('GET', `${apiBaseUrl}/api/rides`)).body;
  const metricsAfter = await safeText(`${apiBaseUrl}/metrics`);
  const coreMetricsAfter = await safeText(`${coreBaseUrl}/metrics`);

  const okResults = results.filter((result) => result.ok);
  const failedResults = results.filter((result) => !result.ok);
  const uniqueRideIds = new Set(
    okResults.map((result) => result.rideId).filter(Boolean),
  );
  const latencies = okResults
    .map((result) => result.latencyMs)
    .sort((a, b) => a - b);
  const runRides = Array.isArray(ridesAfter)
    ? ridesAfter.filter((ride) => ride.passengerId === passenger.body.id)
    : [];

  const delegatedMetricAfter = metricValue(
    metricsAfter,
    'ridefleet_rides_total',
    'type',
    'delegated_out',
  );
  const coreAcceptedAfter = metricValue(
    coreMetricsAfter,
    'ridefleet_rides_local_total',
  );

  const summary = {
    runId,
    startedAt: startedAt.toISOString(),
    apiBaseUrl,
    coreBaseUrl,
    totalRides,
    concurrency,
    observeSeconds,
    forceNoDrivers,
    passengerId: passenger.body.id,
    healthBefore,
    healthAfter,
    driversAvailableAfterSetup: availableDrivers,
    requests: {
      fireMs,
      requestsPerSecond: Number((totalRides / (fireMs / 1000)).toFixed(2)),
      success: okResults.length,
      failed: failedResults.length,
      uniqueRideIds: uniqueRideIds.size,
      averageLatencyMs: latencies.length
        ? Number(
            (
              latencies.reduce((sum, value) => sum + value, 0) /
              latencies.length
            ).toFixed(2),
          )
        : 0,
      p95LatencyMs: percentile(latencies, 0.95),
      maxLatencyMs: latencies.at(-1) ?? 0,
      initialStatuses: groupBy(okResults, 'status'),
    },
    observation: {
      storedRidesForPassenger: runRides.length,
      statesAfterObservation: groupBy(runRides, 'status'),
    },
    deltas: {
      statsDelegatedOut: statsAfter.delegatedOut - statsBefore.delegatedOut,
      statsLocal: statsAfter.local - statsBefore.local,
      clientMetricDelegatedOut:
        delegatedMetricBefore === null || delegatedMetricAfter === null
          ? null
          : delegatedMetricAfter - delegatedMetricBefore,
      coreMetricAccepted:
        coreAcceptedBefore === null || coreAcceptedAfter === null
          ? null
          : coreAcceptedAfter - coreAcceptedBefore,
    },
    failures: failedResults,
  };

  const artifactPath = `${outDir}/manual-stress-${runId}.json`;
  await writeFile(
    artifactPath,
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );

  console.log('');
  console.log('== Resultado resumido ==');
  console.log(`Sucesso: ${summary.requests.success}/${totalRides}`);
  console.log(`Falhas: ${summary.requests.failed}`);
  console.log(`IDs distintos: ${summary.requests.uniqueRideIds}`);
  console.log(
    `Duracao disparo: ${fireMs} ms (${summary.requests.requestsPerSecond} req/s)`,
  );
  console.log(
    `Latencia media: ${summary.requests.averageLatencyMs} ms | p95: ${summary.requests.p95LatencyMs} ms | max: ${summary.requests.maxLatencyMs} ms`,
  );
  console.log(`Delta stats.delegatedOut: ${summary.deltas.statsDelegatedOut}`);
  console.log(`Delta stats.local: ${summary.deltas.statsLocal}`);
  console.log(
    `Delta metric delegated_out: ${summary.deltas.clientMetricDelegatedOut}`,
  );
  console.log(
    `Delta metric Core accepted: ${summary.deltas.coreMetricAccepted}`,
  );
  console.log(`Health depois: ${summary.healthAfter?.status}`);
  console.log(`Artefato JSON: ${artifactPath}`);

  if (
    summary.requests.success !== totalRides ||
    summary.requests.failed !== 0 ||
    summary.requests.uniqueRideIds !== totalRides
  ) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
