const IST_TIMEZONE = 'Asia/Kolkata';

const istFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: IST_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Computes year, 0-based month (0..11), day, and YYYY-MM-DD dateKey in Asia/Kolkata.
 */
export function getIstDateParts(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date value: ${String(dateInput)}`);
  }

  const parts = istFormatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const year = Number(map.year);
  const month = Number(map.month) - 1;
  const day = Number(map.day);
  const dateKey = `${map.year}-${map.month}-${map.day}`;

  return {
    year,
    month,
    day,
    dateKey,
    timestampIso: date.toISOString(),
  };
}

export function getTodayIstISO(now = new Date()) {
  return getIstDateParts(now).dateKey;
}

export function addDaysIstISO(days, now = new Date()) {
  const todayKey = getTodayIstISO(now);
  const [y, m, d] = todayKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + days));
  return utcDate.toISOString().slice(0, 10);
}

/**
 * Computes order priority server-side using Asia/Kolkata calendar dates:
 * - markUrgent === true -> 'Urgent'
 * - dueDate <= today + 1 day -> 'Urgent'
 * - dueDate <= today + 3 days -> 'High'
 * - else -> 'Normal'
 */
export function computeOrderPriority(dueDate, markUrgent = false, now = new Date()) {
  if (markUrgent) return 'Urgent';
  const plusOne = addDaysIstISO(1, now);
  if (dueDate <= plusOne) return 'Urgent';
  const plusThree = addDaysIstISO(3, now);
  if (dueDate <= plusThree) return 'High';
  return 'Normal';
}
