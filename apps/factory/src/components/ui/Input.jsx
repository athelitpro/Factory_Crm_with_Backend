import React from 'react';

export function Input({
  label,
  id,
  icon: Icon,
  trailing,
  error,
  size = 'md',
  className = '',
  ...props
}) {
  const inputClasses = [
    'ui-input',
    size === 'sm' ? 'ui-input--sm' : '',
    Icon ? 'ui-input--with-icon' : '',
    trailing ? 'ui-input--with-trailing' : '',
    error ? 'ui-input--error' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="ui-field">
      {label && (
        <label htmlFor={id} className="ui-field__label">
          {label}
        </label>
      )}
      <div className="ui-input-wrap">
        {Icon && (
          <span className="ui-input-wrap__icon" aria-hidden="true">
            <Icon size={17} />
          </span>
        )}
        <input id={id} className={inputClasses} aria-invalid={Boolean(error)} {...props} />
        {trailing && <div className="ui-input-wrap__trailing">{trailing}</div>}
      </div>
      {error && (
        <span className="ui-field__error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
