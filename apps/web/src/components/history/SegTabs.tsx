type SegTab<T extends string> = {
  value: T;
  label: string;
  /** Contagem real opcional, exibida como chip ao lado do rótulo. */
  count?: number;
};

type SegTabsProps<T extends string> = {
  tabs: readonly SegTab<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
};

/**
 * Tabs segmentadas do histórico (§6.3) — Todas | Locais | Delegadas.
 * Componente próprio (inspirado no PillSelect, mas com chip de contagem real).
 * Estado por `aria-selected` (nunca só cor, §9.3).
 */
export function SegTabs<T extends string>({ tabs, value, onChange, ariaLabel }: SegTabsProps<T>) {
  return (
    <div className="segtabs" role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab) => {
        const active = tab.value === value;
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={['segtabs__tab', active ? 'is-active' : ''].filter(Boolean).join(' ')}
            onClick={() => onChange(tab.value)}
          >
            {tab.label}
            {typeof tab.count === 'number' ? (
              <span className="segtabs__count tnum">{tab.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
