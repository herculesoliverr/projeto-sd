import { FlaskConical } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card } from '../ui';

type SdCardProps = {
  icon: LucideIcon;
  title: string;
  /** Requisito de SD coberto (ex.: "REQ 5"). */
  req?: string;
  /** Task de backend que troca o [SIM] por dado real (§15.3). */
  dep?: string;
  /** Marca o card como ocupando a largura toda da grade. */
  wide?: boolean;
  className?: string;
  children: ReactNode;
};

/**
 * Moldura comum das sub-telas de SD (§7.2–7.5 + filas §7.1).
 *
 * Todo card carrega um SELO visual "dado de exemplo · [SIM]" — honestidade de
 * dados é o critério CENTRAL da T-FE7 (§10.7): nada aqui pode parecer real
 * enquanto o backend não expõe o estado (T-BE4/5/6). O rodapé indica qual task
 * de backend liga o dado real, deixando o ponto de troca óbvio (§15.3).
 */
export function SdCard({ icon: Icon, title, req, dep, wide, className, children }: SdCardProps) {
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
          {req ? <span className="sd-card__req">{req}</span> : null}
        </div>
        <span
          className="sd-card__sim"
          title="Dados ilustrativos — ainda não vêm do backend (§10.7)"
        >
          <FlaskConical size={12} aria-hidden="true" />
          dado de exemplo
          <code>[SIM]</code>
        </span>
      </header>
      <div className="sd-card__body">{children}</div>
      {dep ? (
        <p className="sd-card__dep">
          Vira dado real com <strong>{dep}</strong>.
        </p>
      ) : null}
    </Card>
  );
}
