import React from 'react';

export function Card({ title, subtitle, actions, children, className = '', noPadding = false }) {
  return (
    <section className={`ui-card ${className}`}>
      {(title || actions) && (
        <div className="ui-card__header">
          <div>
            {title && <h2 className="ui-card__title">{title}</h2>}
            {subtitle && <p className="ui-card__subtitle">{subtitle}</p>}
          </div>
          {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actions}</div>}
        </div>
      )}
      <div className={noPadding ? '' : 'ui-card__body'}>{children}</div>
    </section>
  );
}
