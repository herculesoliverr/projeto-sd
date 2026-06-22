import { Database, FlaskConical } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../ui';

type SdCardProps = {
  icon: LucideIcon;
  title: string;
  /** Requisito de SD coberto (ex.: "REQ 5"). */
  req?: string;
  /** Task de backend que troca o [SIM] por dado real (§15.3). Só aparece se `!real`. */
  dep?: string;
  /** Quando true, o dado vem do backend: selo "dado real · [REAL]" e sem rodapé de dependência. */
  real?: boolean;
  /** Marca o card como ocupando a largura toda da grade. */
  wide?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Moldura comum das sub-telas de SD (§7.2–7.5 + filas §7.1).
 *
 * Todo card carrega um SELO visual de honestidade (§10.7) — critério CENTRAL da
 * Federação: ou "dado real · [REAL]" (verde, quando vem do backend) ou "dado de
 * exemplo · [SIM]" (âmbar tracejado, ainda ilustrativo). Nos `[SIM]`, o rodapé
 * indica qual task de backend ligaria o dado real (§15.3).
 */
export function SdCard({
  icon: Icon,
  title,
  req,
  dep,
  real,
  wide,
  className,
  children,
}: SdCardProps) {
  const classes = ['sd-card', wide ? 'sd-card--wide' : '', className ?? '']
    .filter(Boolean)
    .join(' ');

  return (
    <Card className={classes} pad={false}>
      <header className="sd-card__head">
        <span className="sd-card__icon" aria-hidden="true">
          <Icon size={17} />
        </span>
        <div className="sd-card__titles">
          <h3 className="sd-card__title">{title}</h3>
          {req ? (
            // Jargão de spec não vaza sem tradução (§5 P3): tooltip explica o token.
            <span
              className="sd-card__req"
              title={`${req} — requisito do trabalho de Sistemas Distribuídos coberto por este card`}
            >
              {req}
            </span>
          ) : null}
        </div>
        {real ? (
          <span
            className="sd-card__real"
            title="Dado real — vem do backend (§10.7)"
          >
            <Database size={12} aria-hidden="true" />
            dado real
            <code>[REAL]</code>
          </span>
        ) : (
          <span
            className="sd-card__sim"
            title="Dados ilustrativos — ainda não vêm do backend (§10.7)"
          >
            <FlaskConical size={12} aria-hidden="true" />
            dado de exemplo
            <code>[SIM]</code>
          </span>
        )}
      </header>
      <div className="sd-card__body">{children}</div>
      {dep && !real ? (
        <p className="sd-card__dep">
          Vira dado real com <strong>{dep}</strong>.
        </p>
      ) : null}
    </Card>
  );
}
