export interface VelumLogoProps {
  variant?: 'wordmark' | 'mark' | 'lockup';
  size?: 'sm' | 'md' | 'lg';
  tone?: 'dark' | 'light';
  className?: string;
}

const MARK_SIZES: Record<NonNullable<VelumLogoProps['size']>, number> = {
  sm: 18,
  md: 22,
  lg: 28,
};

const WORDMARK_CLASSES: Record<NonNullable<VelumLogoProps['size']>, string> = {
  sm: 'text-[22px] leading-none',
  md: 'text-[26px] leading-none',
  lg: 'text-[36px] leading-none',
};

export function VelumLogo({
  variant = 'wordmark',
  size = 'md',
  tone = 'dark',
  className = '',
}: VelumLogoProps) {
  const strokeColor = tone === 'dark' ? '#111111' : '#FAFAF8';
  const textColor = tone === 'dark' ? 'text-[#111111]' : 'text-[#FAFAF8]';
  const markPx = MARK_SIZES[size];

  const sheetFill = tone === 'dark' ? '#FFFFFF' : '#111111';
  const markSvg = (
    <svg
      width={markPx}
      height={markPx}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden={variant === 'lockup'}
      role={variant === 'mark' ? 'img' : undefined}
      aria-label={variant === 'mark' ? 'Velum' : undefined}
      className="shrink-0"
    >
      {/* Back vellum sheet (upper-right) */}
      <rect
        x="11"
        y="4"
        width="16"
        height="19"
        fill={sheetFill}
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      {/* Front vellum sheet (lower-left) */}
      <rect
        x="5"
        y="9"
        width="16"
        height="19"
        fill={sheetFill}
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
      {/* Overlapping upper-right corner surgical neon accent framed in #111111 */}
      <rect
        x="14"
        y="9"
        width="7"
        height="7"
        fill="#D8FF1F"
        stroke="#111111"
        strokeWidth="1.5"
        strokeLinejoin="miter"
      />
    </svg>
  );

  if (variant === 'mark') {
    return <span className={`inline-flex items-center ${className}`}>{markSvg}</span>;
  }

  const wordmark = (
    <span
      className={`font-display not-italic font-normal tracking-[-0.015em] select-none ${WORDMARK_CLASSES[size]} ${textColor}`}
      style={{ fontFamily: "var(--velum-font-display, 'Instrument Serif', Georgia, serif)" }}
    >
      Velum
    </span>
  );

  if (variant === 'wordmark') {
    return <span className={`inline-flex items-center ${className}`}>{wordmark}</span>;
  }

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {markSvg}
      {wordmark}
    </span>
  );
}
