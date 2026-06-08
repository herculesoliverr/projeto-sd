/**
 * Ordenação causal dos `RideEvent` pelo relógio lógico de Lamport (§7.2 / T-BE4).
 *
 * Extraído de `getRideEvents` (`rides.service.ts`) para testabilidade pura
 * (§18 / T-QA3): mesmo critério, agora isolado e exercitável sem Prisma.
 *
 * `logicalTimestamp` é coluna `String` mas numérica por dentro → ordenar como
 * string quebraria (`"10" < "2"`). Comparamos por `Number`; eventos COM relógio
 * vêm antes dos SEM relógio (`null`/legado), que então caem para `createdAt`.
 * Critério idêntico ao antigo `sortByLamport` do front (`sim-data.ts`).
 */
export type SortableRideEvent = {
  logicalTimestamp: string | null;
  createdAt: Date;
};

export function compareRideEventsByLamport(
  a: SortableRideEvent,
  b: SortableRideEvent,
): number {
  const na = a.logicalTimestamp != null ? Number(a.logicalTimestamp) : NaN;
  const nb = b.logicalTimestamp != null ? Number(b.logicalTimestamp) : NaN;
  const aHas = !Number.isNaN(na);
  const bHas = !Number.isNaN(nb);
  if (aHas && bHas && na !== nb) return na - nb;
  if (aHas !== bHas) return aHas ? -1 : 1; // com relógio vem antes do sem relógio
  return a.createdAt.getTime() - b.createdAt.getTime();
}

/** Ordena (sem mutar a entrada) uma lista de eventos pela ordem de Lamport. */
export function sortRideEventsByLamport<T extends SortableRideEvent>(
  events: T[],
): T[] {
  return [...events].sort(compareRideEventsByLamport);
}
