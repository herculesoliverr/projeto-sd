import type { CSSProperties } from 'react';

type SkeletonProps = {
  width?: string | number;
  height?: string | number;
  radius?: string | number;
  className?: string;
};

export function Skeleton({
  width = '100%',
  height = 16,
  radius,
  className,
}: SkeletonProps) {
  const style: CSSProperties = {
    width,
    height,
    ...(radius != null ? { borderRadius: radius } : {}),
  };
  return (
    <span
      className={['ui-skeleton', className ?? ''].filter(Boolean).join(' ')}
      style={style}
      aria-hidden="true"
    />
  );
}
