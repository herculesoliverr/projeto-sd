import type { CSSProperties, ReactNode } from 'react';

type BadgeProps = {
  children: ReactNode;
  /** Cor semântica (token CSS, ex.: 'var(--info)'). Nunca cor sozinha — use junto de ícone/texto (§9.3). */
  color?: string;
  /** Mostra um dot colorido à esquerda. */
  dot?: boolean;
  className?: string;
};

export function Badge({ children, color, dot = false, className }: BadgeProps) {
  const style = color
    ? ({ '--badge-color': color } as CSSProperties)
    : undefined;
  return (
    <span
      className={['ui-badge', className ?? ''].filter(Boolean).join(' ')}
      style={style}
    >
      {dot ? <span className="ui-badge__dot" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}
