const DE = 'de-DE';

export const time = (ts: number) =>
  new Date(ts).toLocaleTimeString(DE, { hour: '2-digit', minute: '2-digit' });

export const weekday = (ts: number) => new Date(ts).toLocaleDateString(DE, { weekday: 'long' });

export const dayTime = (ts: number, now = Date.now()) =>
  new Date(ts).toDateString() === new Date(now).toDateString()
    ? time(ts)
    : `${new Date(ts).toLocaleDateString(DE, { weekday: 'short' })} ${time(ts)}`;

export const points = (n: number) => n.toLocaleString(DE, { maximumFractionDigits: 1 });

/** 95 min becomes "1 h 35 min". */
export function duration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h >= 20) return `${h.toLocaleString(DE)} h`;
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

/** Time left as 4:07 or 1:04:07. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const p = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
}

export function relative(ts: number, now: number): string {
  const min = Math.round((ts - now) / 60_000);
  if (Math.abs(min) < 1) return 'jetzt';
  const text = duration(Math.abs(min) * 60_000);
  return min > 0 ? `in ${text}` : `vor ${text}`;
}

/** Value for <input type="datetime-local"> in local time. */
export function toInput(ts: number | null): string {
  if (!ts) return '';
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const fromInput = (v: string): number | null => (v ? new Date(v).getTime() : null);

/** Black or white, whichever is easier to read on the given colour. */
export function inkOn(hex: string): string {
  const c = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  return l > 0.22 ? '#111317' : '#ffffff';
}
