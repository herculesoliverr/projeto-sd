import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

type EmptyStateProps = {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
};

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="ui-empty">
      {Icon ? (
        <Icon className="ui-empty__icon" size={40} aria-hidden="true" />
      ) : null}
      <span className="ui-empty__title">{title}</span>
      {description ? <span>{description}</span> : null}
      {action}
    </div>
  );
}
