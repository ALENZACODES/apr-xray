/**
 * Calendar helpers, payment schedules and time conventions.
 *
 * Dates are ISO strings in the form "YYYY-MM-DD". All arithmetic uses UTC, so
 * the results never depend on the machine's time zone. This module is pure:
 * no DOM access and no dependencies.
 */

const DAY_MS = 86400000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse an ISO date into UTC milliseconds.
 * Throws on a malformed string or an impossible calendar date.
 * @param {string} iso
 * @returns {number}
 */
function toMs(iso) {
  const m = typeof iso === 'string' ? ISO_RE.exec(iso) : null;
  if (!m) throw new Error(`Invalid ISO date: ${iso}`);
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    throw new Error(`Invalid ISO date: ${iso}`);
  }
  return ms;
}

/** Format a year, a 1-based month and a day as an ISO date. */
function fmt(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Split an ISO date into numeric year, 1-based month and day. */
function ymd(iso) {
  const ms = toMs(iso);
  const dt = new Date(ms);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** Number of days in a 1-based month. */
function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** True when iso is a real calendar date in YYYY-MM-DD form. */
export function isIsoDate(iso) {
  try { toMs(iso); return true; } catch { return false; }
}

/** True for leap years in the Gregorian calendar. */
export function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/**
 * Add a whole number of calendar days to an ISO date.
 * @param {string} iso
 * @param {number} n integer, may be negative
 * @returns {string}
 */
export function addDays(iso, n) {
  if (!Number.isInteger(n)) throw new Error(`addDays: day count must be an integer, got ${n}`);
  const dt = new Date(toMs(iso) + n * DAY_MS);
  return fmt(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * Add whole months to an ISO date and set the day to anchorDay, clamped to the
 * last day of the target month. The clamp applies to anchorDay each time, so a
 * short month does not shift later dates.
 *
 * Example: addMonthsClamped('2027-01-31', 1, 31) gives '2027-02-28'.
 *
 * @param {string} iso base date; only its year and month are used
 * @param {number} n months to add, integer, may be negative
 * @param {number} anchorDay day of month to aim for, 1 to 31
 * @returns {string}
 */
export function addMonthsClamped(iso, n, anchorDay) {
  if (!Number.isInteger(n)) throw new Error(`addMonthsClamped: month count must be an integer, got ${n}`);
  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new Error(`addMonthsClamped: anchor day must be 1 to 31, got ${anchorDay}`);
  }
  const { y, m } = ymd(iso);
  const index = y * 12 + (m - 1) + n;
  const ny = Math.floor(index / 12);
  const nm = index - ny * 12 + 1;
  return fmt(ny, nm, Math.min(anchorDay, daysInMonth(ny, nm)));
}

/**
 * Payment dates for a regular schedule. Payment k is numbered from 1.
 *
 * - weekly: funding date plus 7k days
 * - biweekly: funding date plus 14k days
 * - monthly: the funding day of month, in month m0 + k, clamped to month end
 * - semimonthly: the funding day of month and 15 days later, each clamped to
 *   month end, in date order and strictly after the funding date. When the
 *   funding day is 31, both dates of a month can fall on the same day, and the
 *   schedule then lists that day twice.
 *
 * @param {string} fundedIso funding date
 * @param {number} count number of payment dates to return
 * @param {'weekly'|'biweekly'|'monthly'|'semimonthly'} frequency
 * @returns {string[]} ISO dates in order
 */
export function schedule(fundedIso, count, frequency) {
  if (!Number.isInteger(count) || count < 0) throw new Error(`schedule: bad payment count ${count}`);
  const out = [];
  if (frequency === 'weekly' || frequency === 'biweekly') {
    const step = frequency === 'weekly' ? 7 : 14;
    for (let k = 1; k <= count; k++) out.push(addDays(fundedIso, step * k));
    return out;
  }
  if (frequency === 'monthly') {
    const anchor = ymd(fundedIso).d;
    for (let k = 1; k <= count; k++) out.push(addMonthsClamped(fundedIso, k, anchor));
    return out;
  }
  if (frequency === 'semimonthly') {
    const anchor = ymd(fundedIso).d;
    const fundedMs = toMs(fundedIso);
    for (let m = 0; out.length < count; m++) {
      for (const day of [anchor, anchor + 15]) {
        if (out.length === count) break;
        const iso = addMonthsClamped(fundedIso, m, Math.min(day, 31));
        if (toMs(iso) > fundedMs) out.push(iso);
      }
    }
    return out;
  }
  throw new Error(`schedule: no regular schedule for frequency ${frequency}`);
}

/**
 * Time from one date to another, in years, under a dated convention.
 *
 * - days365: whole calendar days divided by 365.
 * - actual: the interval is split at each 1 January. Each segment is its days
 *   divided by 365, or by 366 when its calendar year is a leap year. The
 *   segment values are summed.
 *
 * @param {string} fromIso earlier date
 * @param {string} toIso later or equal date
 * @param {'days365'|'actual'} convention
 * @returns {number} years
 */
export function yearFraction(fromIso, toIso, convention) {
  const a = toMs(fromIso);
  const b = toMs(toIso);
  if (b < a) throw new Error(`yearFraction: ${toIso} is before ${fromIso}`);
  if (convention === 'days365') return (b - a) / DAY_MS / 365;
  if (convention === 'actual') {
    let total = 0;
    let cur = a;
    while (cur < b) {
      const y = new Date(cur).getUTCFullYear();
      const nextJan = Date.UTC(y + 1, 0, 1);
      const seg = Math.min(nextJan, b);
      total += (seg - cur) / DAY_MS / (isLeapYear(y) ? 366 : 365);
      cur = seg;
    }
    return total;
  }
  throw new Error(`yearFraction: unsupported convention ${convention}`);
}
