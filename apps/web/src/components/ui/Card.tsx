import type { HTMLAttributes } from 'react';

type CardProps = HTMLAttributes<HTMLDivElement> & {
  pop?: boolean;
  /** Aplica padding interno padrão (20px). */
  pad?: boolean;
};

export function Card({
  pop = false,
  pad = true,
  className,
  ...rest
}: CardProps) {
  const classes = [
    'ui-card',
    pop ? 'ui-card--pop' : '',
    pad ? 'ui-card__pad' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classes} {...rest} />;
}
