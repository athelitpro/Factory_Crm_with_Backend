import React from 'react';

/**
 * Distinct SVG garment icons for AthleitPRO's four factory product types:
 * T-shirt, Tracks, Shorts, and Jacket.
 */
export function ProductTypeIcon({ type, size = 16, className = '' }) {
  const props = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    className,
    'aria-hidden': 'true',
  };

  if (type === 'Tracks') {
    // Athletic track pants with waistband, drawstrings, and tapered legs
    return (
      <svg {...props}>
        <path d="M7 3h10l1 4-2 14h-3.5l-.5-10-.5 10H8L6 7l1-4Z" />
        <path d="M7 6.5h10" />
        <path d="M11 6.5v2.5" />
        <path d="M13 6.5v2.5" />
      </svg>
    );
  }

  if (type === 'Shorts') {
    // Athletic training shorts with waistband and split hem
    return (
      <svg {...props}>
        <path d="M6.5 4h11l1.5 11.5h-5.2L12 11l-1.8 4.5H5L6.5 4Z" />
        <path d="M6.2 7h11.6" />
      </svg>
    );
  }

  if (type === 'Jacket') {
    // Zip-up sports jacket with collar, long sleeves, and center zip
    return (
      <svg {...props}>
        <path d="M9 3l3 2 3-2 4 3 2 7-3.5 1-1.5-4.5V21H8V9.5L6.5 14 3 13l2-7 4-3Z" />
        <path d="M12 5v16" />
        <path d="M9.5 3.3L12 6l2.5-2.7" />
      </svg>
    );
  }

  // Default: T-shirt (crew neck short-sleeve tee)
  return (
    <svg {...props}>
      <path d="M8.5 3.5a3.5 3.5 0 0 0 7 0L20 5.5l2 4.5-3.5 1.5L17.5 9V20.5h-11V9L5.5 11.5 2 10l2-4.5 4.5-2Z" />
    </svg>
  );
}
