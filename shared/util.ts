import type { Match, Person, Settings } from './types.ts';

export const HOUR = 3_600_000;
export const MINUTE = 60_000;
export const DAY = 24 * HOUR;

export function displayName(p: Pick<Person, 'name' | 'nickname'>): string {
  return p.nickname || p.name;
}

export function formatLabel(m: Pick<Match, 'teamSize'>): string {
  return m.teamSize === 0 ? 'Ganzes Team' : `${m.teamSize} gegen ${m.teamSize}`;
}

/** Local calendar date as YYYY-MM-DD. */
export function localDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** All calendar days the event covers, at most 14. */
export function eventDays(s: Pick<Settings, 'startsAt' | 'endsAt'>): string[] {
  if (!s.startsAt || !s.endsAt) return [];
  const days: string[] = [];
  const d = new Date(s.startsAt);
  d.setHours(12, 0, 0, 0);
  const last = localDate(s.endsAt);
  while (days.length < 14) {
    const day = localDate(d.getTime());
    if (day > last) break;
    days.push(day);
    d.setDate(d.getDate() + 1);
  }
  return days;
}

export function attendsOn(p: Pick<Person, 'days'>, ts: number): boolean {
  return p.days.length === 0 || p.days.includes(localDate(ts));
}
