import React from 'react';

export function Badge({ children, tone = 'neutral', className = '' }) {
  return <span className={`ui-badge ui-badge--${tone} ${className}`}>{children}</span>;
}
