import React from 'react';

export function BrandLogo({ variant = 'horizontal', size = 'md', showTagline = false }) {
  if (variant === 'lockup') {
    const heightMap = { sm: 68, md: 92, lg: 118 };
    return (
      <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}>
        <img
          src="/brand/athelitpro-lockup.png?v=2"
          alt="AthleitPRO — Be Fearless"
          style={{
            height: heightMap[size] || 92,
            width: 'auto',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      </div>
    );
  }

  if (variant === 'mark') {
    const heightMap = { sm: 28, md: 34, lg: 44 };
    return (
      <img
        src="/brand/athelitpro-mark.png?v=2"
        alt="AthleitPRO"
        style={{
          height: heightMap[size] || 34,
          width: 'auto',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    );
  }

  // Horizontal lockup for app shell header/sidebar: official mark + official wordmark side by side
  const markH = size === 'lg' ? 48 : size === 'sm' ? 28 : 34;
  const wordH = size === 'lg' ? 30 : size === 'sm' ? 18 : 22;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <img
        src="/brand/athelitpro-mark.png?v=2"
        alt=""
        aria-hidden="true"
        style={{ height: markH, width: 'auto', objectFit: 'contain', display: 'block' }}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <img
          src="/brand/athelitpro-wordmark.png"
          alt="AthleitPRO"
          style={{ height: wordH, width: 'auto', objectFit: 'contain', display: 'block' }}
        />
        {showTagline && (
          <img
            src="/brand/athelitpro-tagline.png"
            alt="Be Fearless"
            style={{ height: 9, width: 'auto', objectFit: 'contain', display: 'block', alignSelf: 'flex-start' }}
          />
        )}
      </div>
    </div>
  );
}
