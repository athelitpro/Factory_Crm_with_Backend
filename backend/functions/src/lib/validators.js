import { HttpsError } from 'firebase-functions/v2/https';

export function assertPlainObject(value, fieldName = 'payload') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be an object.`);
  }
  return value;
}

export function rejectUnknownKeys(obj, allowedKeys, contextName = 'request') {
  const allowed = new Set(allowedKeys);
  const unknown = Object.keys(obj).filter((k) => !allowed.has(k));
  if (unknown.length > 0) {
    throw new HttpsError(
      'invalid-argument',
      `Unknown field(s) in ${contextName}: ${unknown.join(', ')}.`
    );
  }
}

export function requireNonEmptyString(value, fieldName, { maxLength = 500 } = {}) {
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new HttpsError('invalid-argument', `${fieldName} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be at most ${maxLength} characters.`
    );
  }
  return trimmed;
}

export function optionalString(value, fieldName, { defaultValue = '', maxLength = 2000 } = {}) {
  if (value === undefined || value === null) return defaultValue;
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be at most ${maxLength} characters.`
    );
  }
  return trimmed;
}

export function optionalNullableString(value, fieldName, { maxLength = 2000 } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a string or null.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be at most ${maxLength} characters.`
    );
  }
  return trimmed || null;
}

export function requireBoolean(value, fieldName) {
  if (typeof value !== 'boolean') {
    throw new HttpsError('invalid-argument', `${fieldName} must be a boolean.`);
  }
  return value;
}

export function optionalBoolean(value, fieldName, defaultValue) {
  if (value === undefined) return defaultValue;
  return requireBoolean(value, fieldName);
}

export function requireNumberInRange(value, fieldName, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be a valid number.`);
  }
  if (integer && !Number.isInteger(value)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be an integer.`);
  }
  if (value < min || value > max) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be between ${min} and ${max}.`
    );
  }
  return value;
}

export function requireEnum(value, allowedValues, fieldName) {
  if (typeof value !== 'string' || !allowedValues.includes(value)) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must be one of: ${allowedValues.join(', ')}.`
    );
  }
  return value;
}

export function requireIsoDate(value, fieldName) {
  const str = requireNonEmptyString(value, fieldName, { maxLength: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be in YYYY-MM-DD format.`);
  }
  const d = new Date(`${str}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== str) {
    throw new HttpsError('invalid-argument', `${fieldName} is not a valid calendar date.`);
  }
  return str;
}

export function optionalIsoDate(value, fieldName, defaultValue) {
  if (value === undefined || value === null || value === '') return defaultValue;
  return requireIsoDate(value, fieldName);
}

export function requireEmail(value, fieldName = 'email') {
  const str = requireNonEmptyString(value, fieldName, { maxLength: 254 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be a valid email address.`);
  }
  return str;
}

export function optionalEmail(value, fieldName = 'email', defaultValue = '') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return defaultValue;
  }
  return requireEmail(value, fieldName);
}

/**
 * Extracts trailing 10 digits for Indian mobile numbers.
 */
export function normalizePhone10(phone) {
  if (typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.slice(-10);
}

export function requirePhone10(value, fieldName = 'phone') {
  const raw = requireNonEmptyString(value, fieldName, { maxLength: 32 });
  const normalized = normalizePhone10(raw);
  if (!/^\d{10}$/.test(normalized) || /^0{10}$/.test(normalized)) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldName} must contain a valid 10-digit mobile number.`
    );
  }
  return { raw, normalized };
}

function sanitizeSleeveMap(rawMap, contextLabel) {
  if (rawMap === undefined || rawMap === null) return {};
  assertPlainObject(rawMap, contextLabel);
  const out = {};
  for (const [size, qtyRaw] of Object.entries(rawMap)) {
    const cleanSize = String(size).trim();
    if (!cleanSize || cleanSize.length > 16) {
      throw new HttpsError('invalid-argument', `Invalid size key "${size}" in ${contextLabel}.`);
    }
    if (qtyRaw === '' || qtyRaw === null || qtyRaw === undefined) continue;
    const qty = typeof qtyRaw === 'string' ? Number(qtyRaw) : qtyRaw;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 0 || qty > 1000000) {
      throw new HttpsError(
        'invalid-argument',
        `Quantity for size "${cleanSize}" in ${contextLabel} must be a non-negative integer.`
      );
    }
    if (qty > 0) {
      out[cleanSize] = qty;
    }
  }
  return out;
}

export function sanitizeAndTotalSizeGrid(rawGrid, contextLabel = 'sizeGrid') {
  assertPlainObject(rawGrid, contextLabel);
  rejectUnknownKeys(rawGrid, ['half', 'full'], contextLabel);
  const half = sanitizeSleeveMap(rawGrid.half, `${contextLabel}.half`);
  const full = sanitizeSleeveMap(rawGrid.full, `${contextLabel}.full`);

  let total = 0;
  for (const v of Object.values(half)) total += v;
  for (const v of Object.values(full)) total += v;

  return {
    sizeGrid: { half, full },
    totalQty: total,
  };
}
