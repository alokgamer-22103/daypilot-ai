/**
 * Timezone-aware date and time utilities.
 * - All persisted timestamps are UTC ISO strings.
 * - All local_date values are YYYY-MM-DD in the user's IANA timezone.
 * - Handles DST and post-midnight bedtimes cleanly.
 */

export function nowUtcIso(now: Date = new Date()): string {
  return now.toISOString();
}

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getLocalDateString(timezone: string, date: Date = new Date()): string {
  const safeTz = isValidTimezone(timezone) ? timezone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getLocalTimeHHMM(timezone: string, date: Date = new Date()): string {
  const safeTz = isValidTimezone(timezone) ? timezone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: safeTz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/**
 * Computes the UTC timestamp when the user's current local calendar day ends (next local midnight).
 * Works across DST transitions by probing around +24h and finding the exact minute boundary.
 */
export function getNextLocalMidnightUtc(timezone: string, fromDate: Date = new Date()): string {
  const safeTz = isValidTimezone(timezone) ? timezone : 'UTC';
  const currentLocalDate = getLocalDateString(safeTz, fromDate);

  // Step forward in 1-hour increments up to 28 hours to find the first hour on a new local date,
  // then refine by minute.
  let probe = new Date(fromDate.getTime());
  for (let h = 1; h <= 28; h++) {
    const candidate = new Date(fromDate.getTime() + h * 3600_000);
    if (getLocalDateString(safeTz, candidate) !== currentLocalDate) {
      // Binary search between candidate - 1h and candidate
      let low = candidate.getTime() - 3600_000;
      let high = candidate.getTime();
      while (high - low > 60_000) {
        const mid = Math.floor((low + high) / 2);
        if (getLocalDateString(safeTz, new Date(mid)) === currentLocalDate) {
          low = mid;
        } else {
          high = mid;
        }
      }
      probe = new Date(high);
      probe.setUTCSeconds(0, 0);
      return probe.toISOString();
    }
  }
  return new Date(fromDate.getTime() + 24 * 3600_000).toISOString();
}

export function addDaysToLocalDate(localDate: string, days: number): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Resolves a bedtime (e.g. "01:15" after midnight) relative to the review's localDate.
 * If bedtime is between 00:00 and 06:00, it belongs to the next calendar day (localDate + 1),
 * while the review itself remains anchored to localDate.
 */
export function resolveBedtimeLocalDate(reviewLocalDate: string, bedtimeHHMM: string): string {
  const [hourStr] = bedtimeHHMM.split(':');
  const hour = Number(hourStr ?? 23);
  if (hour >= 0 && hour < 6) {
    return addDaysToLocalDate(reviewLocalDate, 1);
  }
  return reviewLocalDate;
}

export function parseHHMMToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
