import React, { useId } from 'react';

/**
 * Shared SVG geometry for the Somatra "Twin-Slash Architectural Heart" brand mark.
 * Exported so SomatraSplash can animate the exact same paths with zero geometric drift.
 *
 * Coordinate space: 0 0 100 100
 * - Every diagonal segment in the architectural heart is 45°.
 * - The two parallel 45° forward-motion slashes intersect the lower-left edge at an exact 90° angle.
 */
export const SOMATRA_BRAND_COLORS = {
  obsidian: '#0A0C10',
  crimson: '#EF233C',
  white: '#FFFFFF',
} as const;

export const SOMATRA_HEART_PATH =
  'M 50 29 L 36 15 L 22 15 L 10 27 L 10 46 L 50 86 L 90 46 L 90 27 L 78 15 L 64 15 Z';

export const SOMATRA_SLASH_1_PATH = 'M 11 71 L 37 45';
export const SOMATRA_SLASH_2_PATH = 'M 19.5 79.5 L 43.5 55.5';

/** Exact perimeter of SOMATRA_HEART_PATH in SVG user units (~252.68). */
export const SOMATRA_HEART_PERIMETER = 253;

/** Exact lengths of the two slashes in SVG user units. */
export const SOMATRA_SLASH_1_LENGTH = 37;
export const SOMATRA_SLASH_2_LENGTH = 34;

export interface SomatraLogoProps {
  /** 'icon' renders only the heart + twin slashes; 'lockup' centers the icon above the SOMATRA wordmark. */
  variant?: 'icon' | 'lockup';
  /** Pixel size of the icon mark (default 32 for 'icon', 120 for 'lockup'). */
  size?: number;
  /** Optional rounded obsidian tile backdrop behind the icon. */
  showBackdrop?: boolean;
  className?: string;
}

export const SomatraLogo: React.FC<SomatraLogoProps> = ({
  variant = 'icon',
  size,
  showBackdrop = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const maskId = `somatra-slash-cutout-${uid}`;

  const resolvedSize = size ?? (variant === 'lockup' ? 120 : 32);

  const iconSvg = (
    <svg
      width={resolvedSize}
      height={resolvedSize}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Somatra"
      className="shrink-0 select-none"
    >
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <rect x="0" y="0" width="100" height="100" fill="#FFFFFF" />
          <path
            d={SOMATRA_SLASH_1_PATH}
            stroke="#000000"
            strokeWidth="12.5"
            strokeLinecap="square"
          />
          <path
            d={SOMATRA_SLASH_2_PATH}
            stroke="#000000"
            strokeWidth="12.5"
            strokeLinecap="square"
          />
        </mask>
      </defs>

      {showBackdrop && (
        <rect
          x="0"
          y="0"
          width="100"
          height="100"
          rx="22"
          fill={SOMATRA_BRAND_COLORS.obsidian}
        />
      )}

      {/* Architectural crimson heart outline with precision mask cutout */}
      <path
        d={SOMATRA_HEART_PATH}
        stroke={SOMATRA_BRAND_COLORS.crimson}
        strokeWidth="7.5"
        strokeLinejoin="miter"
        strokeMiterlimit="3"
        mask={`url(#${maskId})`}
      />

      {/* Twin 45° forward-motion white slashes */}
      <path
        d={SOMATRA_SLASH_1_PATH}
        stroke={SOMATRA_BRAND_COLORS.white}
        strokeWidth="6"
        strokeLinecap="butt"
      />
      <path
        d={SOMATRA_SLASH_2_PATH}
        stroke={SOMATRA_BRAND_COLORS.white}
        strokeWidth="6"
        strokeLinecap="butt"
      />
    </svg>
  );

  if (variant === 'icon') {
    return (
      <span className={`inline-flex shrink-0 items-center justify-center ${className}`}>
        {iconSvg}
      </span>
    );
  }

  const wordmarkFontSize = Math.max(12, Math.round(resolvedSize * 0.19));
  const gapPx = Math.max(8, Math.round(resolvedSize * 0.14));

  return (
    <div
      className={`inline-flex flex-col items-center justify-center select-none ${className}`}
      style={{ gap: `${gapPx}px` }}
    >
      {iconSvg}
      <span
        className="font-extrabold uppercase text-white leading-none"
        style={{
          fontSize: `${wordmarkFontSize}px`,
          letterSpacing: '0.24em',
          paddingLeft: '0.24em',
          color: SOMATRA_BRAND_COLORS.white,
        }}
      >
        SOMATRA
      </span>
    </div>
  );
};

export default SomatraLogo;
