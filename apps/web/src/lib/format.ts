/**
 * Formatação de distância e duração compartilhada entre as telas (T-PF-T3).
 *
 * Extraído do `/solicitar` (S7) para reuso no `/acompanhar` sem duplicar código
 * (DRY). A distância vem em km; a duração, em minutos. Ambos saem legíveis em
 * pt-BR. Nada de Leaflet/OSRM aqui — só formatação pura.
 */

/**
 * Rótulo curto e estável de uma corrida (§5 P2): `#A2` dos 2 primeiros caracteres
 * alfanuméricos do id. O uuid completo deve ir no `title` do elemento — o tag
 * curto serve só de ponte visual entre os cards (Lamport ↔ Delegação ↔ Locks).
 */
export function rideTag(id: string): string {
  const alnum = id.replace(/[^a-z0-9]/gi, '');
  // Em uuids os 2 primeiros hex já distinguem; em ids legíveis com sufixo
  // numérico ("sim-ride-0427") o prefixo é igual para todos — usa o FIM.
  const uuidish = /^[0-9a-f]{8}(-|$)/i.test(id);
  const part = uuidish ? alnum.slice(0, 2) : alnum.slice(-2);
  return `#${(part || '??').toUpperCase()}`;
}

/** Distância em km legível: < 1 km em metros, senão "X,X km" (PT-BR). */
export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

/**
 * Duração legível e **progressiva** a partir de minutos: escala min → h → dias →
 * meses → anos, sempre mostrando a unidade principal + a próxima menor quando há
 * resto (ex.: "~45 min", "~1 h 15 min", "~2 dias 3 h", "~1 ano 2 meses").
 */
export function formatDuration(min: number): string {
  const total = Math.max(1, Math.round(min));
  const H = 60;
  const D = 60 * 24;
  const MO = D * 30; // mês aproximado de 30 dias
  const Y = D * 365;
  const unit = (n: number, singular: string, plural: string) =>
    `${n} ${n === 1 ? singular : plural}`;

  if (total < H) return `~${total} min`;
  if (total < D) {
    const h = Math.floor(total / H);
    const m = total % H;
    return m ? `~${h} h ${m} min` : `~${h} h`;
  }
  if (total < MO) {
    const d = Math.floor(total / D);
    const h = Math.floor((total % D) / H);
    return h
      ? `~${unit(d, 'dia', 'dias')} ${h} h`
      : `~${unit(d, 'dia', 'dias')}`;
  }
  if (total < Y) {
    const mo = Math.floor(total / MO);
    const d = Math.floor((total % MO) / D);
    return d
      ? `~${unit(mo, 'mês', 'meses')} ${unit(d, 'dia', 'dias')}`
      : `~${unit(mo, 'mês', 'meses')}`;
  }
  const y = Math.floor(total / Y);
  const mo = Math.floor((total % Y) / MO);
  return mo
    ? `~${unit(y, 'ano', 'anos')} ${unit(mo, 'mês', 'meses')}`
    : `~${unit(y, 'ano', 'anos')}`;
}
