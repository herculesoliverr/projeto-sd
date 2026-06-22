/**
 * BridgeMark — logo "ponte suspensa" da marca RideBridge (§10.1).
 * Port do SVG do protótipo (lib.jsx). Fonte de verdade do logo no app.
 */
type BridgeMarkProps = {
  size?: number;
  className?: string;
  title?: string;
};

export function BridgeMark({
  size = 28,
  className,
  title = 'RideBridge',
}: BridgeMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role="img"
      aria-label={title}
      className={className}
    >
      {/* tabuleiro da ponte */}
      <path
        d="M3 21h26"
        stroke="var(--bridge-orange)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* torres */}
      <path
        d="M9 21V8M23 21V8"
        stroke="var(--graphite)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* cabos suspensos (catenária) */}
      <path
        d="M9 8C12.5 16 19.5 16 23 8"
        stroke="var(--bridge-orange)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M9 8C5.5 11 4 16 3 21M23 8c3.5 3 5 8 6 13"
        stroke="var(--urban-teal)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* pendurais */}
      <path
        d="M13 21v-8M16 21v-9M19 21v-8"
        stroke="var(--graphite)"
        strokeWidth="1.4"
        strokeLinecap="round"
        opacity="0.6"
      />
    </svg>
  );
}
