import { type ReactNode, useCallback, useState } from 'react';
import type { Match, PlaySession, Score, Stats } from '../../shared/types.ts';
import { displayName, HOUR } from '../../shared/util.ts';
import { dayTime, duration, points, time } from './format.ts';
import { useSlice } from './live.ts';

/** Checked for colour vision deficiencies on the dark surface. Order matters, never cycle. */
export const SERIES = [
  '#338ced',
  '#e76624',
  '#00a888',
  '#d28e05',
  '#e24d8b',
  '#0aac23',
  '#9887ef',
  '#eb6263',
];
export const FUN = SERIES[0]!;
export const VERSUS = SERIES[1]!;
const OTHER = '#747a84';

/** A callback ref, because the element often appears only after the first data has arrived. */
function useWidth(): [(el: HTMLDivElement | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const o = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, width];
}

function Tip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const side = x > width / 2 ? { right: width - x + 10 } : { left: x + 10 };
  return (
    <div className="tip" style={side}>
      {children}
    </div>
  );
}

export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}>
          <i style={{ background: i.color }} />
          {i.label}
        </span>
      ))}
    </div>
  );
}

const niceStep = (max: number, ticks: number) => {
  const raw = max / ticks || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((f) => f * p).find((s) => s >= raw)!;
};

/** Team score over the course of the event, one step per result. */
export function ScoreHistory({ height = 260, big = false }: { height?: number; big?: boolean }) {
  const [ref, width] = useWidth();
  const teams = useSlice('teams');
  const score: Score = useSlice('score');
  const [hover, setHover] = useState<number | null>(null);
  const h = score.history;
  const f = big ? 22 : 13;
  if (h.length === 0) return <p className="empty">Der Verlauf beginnt mit dem ersten Ergebnis.</p>;

  const pad = { l: f * 2.6, r: f * 4, t: f, b: f * 2 };
  const steps = [{ label: 'Start', totals: {} as Record<string, number>, at: h[0]!.at }, ...h];
  const values = steps.flatMap((s) => teams.map((t) => s.totals[t.id] ?? 0));
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const step = niceStep(max - min, 4);
  const top = Math.ceil(max / step) * step;
  const low = Math.floor(min / step) * step;
  const x = (i: number) => pad.l + (i / (steps.length - 1)) * (width - pad.l - pad.r);
  const y = (v: number) => height - pad.b - ((v - low) / (top - low)) * (height - pad.t - pad.b);
  const ticks = Array.from({ length: Math.round((top - low) / step) + 1 }, (_, i) => low + i * step);

  // Keep the labels at the line ends apart when the teams are close.
  const ends = teams
    .map((t) => ({ t, v: steps.at(-1)!.totals[t.id] ?? 0 }))
    .sort((a, b) => b.v - a.v)
    .map((e) => ({ ...e, y: y(e.v) }));
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + f * 1.2);

  const at = hover === null ? null : steps[hover];
  return (
    <div className="chart" ref={ref}>
      <Legend items={teams.map((t) => ({ color: t.color, label: t.name }))} />
      {width > 0 && (
        <svg
          width={width}
          height={height}
          style={{ fontSize: f }}
          onPointerMove={(e) => {
            const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
            const i = Math.round(((px - pad.l) / (width - pad.l - pad.r)) * (steps.length - 1));
            setHover(Math.min(steps.length - 1, Math.max(0, i)));
          }}
          onPointerLeave={() => setHover(null)}
        >
          <title>Punkteverlauf der Teams</title>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {points(t)}
              </text>
            </g>
          ))}
          <text x={pad.l} y={height - 4}>
            {dayTime(h[0]!.at)}
          </text>
          {h.length > 1 && (
            <text x={width - pad.r} y={height - 4} textAnchor="end">
              {dayTime(h.at(-1)!.at)}
            </text>
          )}
          {hover !== null && (
            <line className="cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} />
          )}
          {teams.map((t) => (
            <path
              key={t.id}
              fill="none"
              stroke={t.color}
              strokeWidth={big ? 5 : 2}
              strokeLinejoin="round"
              d={steps
                .map(
                  (s, i) =>
                    `${i === 0 ? `M${x(0)}` : `H${x(i)}V`}${i === 0 ? ',' : ''}${y(s.totals[t.id] ?? 0)}`,
                )
                .join('')}
            />
          ))}
          {ends.map((e) => (
            <g key={e.t.id}>
              <circle
                className="ring"
                cx={x(steps.length - 1)}
                cy={y(e.v)}
                r={big ? 9 : 5}
                fill={e.t.color}
              />
              <text className="strong" x={x(steps.length - 1) + f} y={e.y} dominantBaseline="middle">
                {points(e.v)}
              </text>
            </g>
          ))}
        </svg>
      )}
      {at && hover !== null && (
        <Tip x={x(hover)} width={width}>
          <b>{at.label}</b>
          {hover > 0 && <small>{dayTime(at.at)}</small>}
          {teams.map((t) => (
            <span key={t.id}>
              <i style={{ background: t.color }} />
              {t.name}: {points(at.totals[t.id] ?? 0)}
            </span>
          ))}
        </Tip>
      )}
    </div>
  );
}

export interface BarRow {
  key: string;
  label: ReactNode;
  fun: number;
  versus: number;
  detail?: string;
}

/** Horizontal bars for play time, split into fun and versus. */
export function PlayTimeBars({ rows, legend = true }: { rows: BarRow[]; legend?: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.fun + r.versus));
  return (
    <div className="bars">
      {legend && (
        <Legend
          items={[
            { color: FUN, label: 'Zum Spaß' },
            { color: VERSUS, label: 'Im Versus' },
          ]}
        />
      )}
      {rows.map((r) => (
        <div
          key={r.key}
          className="bar-row"
          title={`Zum Spaß ${duration(r.fun)}, im Versus ${duration(r.versus)}${r.detail ? `, ${r.detail}` : ''}`}
        >
          <span className="bar-label">{r.label}</span>
          <span className="bar-track">
            <span className="bar" style={{ width: `${((r.fun + r.versus) / max) * 100}%` }}>
              {r.fun > 0 && <i style={{ flexGrow: r.fun, background: FUN }} />}
              {r.versus > 0 && <i style={{ flexGrow: r.versus, background: VERSUS }} />}
            </span>
          </span>
          <span className="bar-value">{duration(r.fun + r.versus)}</span>
        </div>
      ))}
    </div>
  );
}

/** Play time of everybody per clock hour. */
export function HourColumns({ stats, height = 180 }: { stats: Stats; height?: number }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const { hours } = stats;
  if (hours.length === 0) return <p className="empty">Noch keine Spielzeit erfasst.</p>;
  const max = Math.max(...hours.map((h) => h.ms), HOUR);
  const step = niceStep(max / HOUR, 3);
  const top = Math.ceil(max / HOUR / step) * step;
  const pad = { l: 34, b: 22, t: 8 };
  const slot = (width - pad.l) / hours.length;
  const y = (v: number) => pad.t + (1 - v / top) * (height - pad.t - pad.b);
  const labelEvery = Math.max(1, Math.ceil(44 / slot));
  return (
    <div className="chart" ref={ref}>
      {width > 0 && (
        <svg width={width} height={height} onPointerLeave={() => setHover(null)}>
          <title>Spielzeit pro Stunde</title>
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((t) => (
            <g key={t}>
              <line className="grid" x1={pad.l} x2={width} y1={y(t)} y2={y(t)} />
              <text x={pad.l - 6} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {points(t)} h
              </text>
            </g>
          ))}
          {hours.map((h, i) => {
            const w = Math.max(1, Math.min(24, slot - 2));
            const v = h.ms / HOUR;
            const px = pad.l + i * slot + (slot - w) / 2;
            const r = Math.min(4, w / 2, y(0) - y(v));
            return (
              <g key={h.at} onPointerEnter={() => setHover(i)}>
                <rect x={pad.l + i * slot} y={0} width={slot} height={height - pad.b} fill="transparent" />
                {v > 0 && (
                  <path
                    fill={FUN}
                    opacity={hover === null || hover === i ? 1 : 0.5}
                    d={`M${px},${y(0)}V${y(v) + r}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}V${y(0)}z`}
                  />
                )}
                {i % labelEvery === 0 && (
                  <text x={pad.l + i * slot} y={height - 4}>
                    {new Date(h.at).getHours()} Uhr
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hover !== null && hours[hover] && (
        <Tip x={pad.l + (hover + 0.5) * slot} width={width}>
          <b>{dayTime(hours[hover].at)}</b>
          <span>{duration(hours[hover].ms)} zusammen gespielt</span>
        </Tip>
      )}
    </div>
  );
}

/** Who played what and when. One row per person, one colour per game. */
export function Timeline({ sessions, now, only }: { sessions: PlaySession[]; now: number; only?: number }) {
  const [ref, width] = useWidth();
  const people = useSlice('people');
  const matches = useSlice('matches');
  const [hover, setHover] = useState<{ s: PlaySession; x: number } | null>(null);
  const list = sessions.filter((s) => only === undefined || s.personId === only);
  if (list.length === 0) return <p className="empty">Noch keine Spielzeit erfasst.</p>;

  // Colours go to games in the order they first appeared, so they never change during the event.
  const names = [...new Set(sessions.map((s) => s.name))];
  const color = (name: string) => SERIES[names.indexOf(name)] ?? OTHER;
  const from = Math.min(...list.map((s) => s.startedAt));
  const to = Math.max(from + HOUR, ...list.map((s) => s.endedAt ?? now));
  const labelWidth = only === undefined ? Math.min(120, width * 0.25) : 0;
  const x = (t: number) => labelWidth + ((t - from) / (to - from)) * (width - labelWidth);
  const rows = people.filter((p) => list.some((s) => s.personId === p.id));
  const rowH = 26;
  const height = rows.length * rowH + 24;
  const tickEvery =
    [1, 2, 3, 6, 12, 24].find((h) => ((to - from) / (h * HOUR)) * 58 < width - labelWidth) ?? 24;
  const ticks: number[] = [];
  const d = new Date(from);
  d.setMinutes(0, 0, 0);
  while (d.getTime() < to) {
    if (d.getTime() >= from && d.getHours() % tickEvery === 0) ticks.push(d.getTime());
    d.setHours(d.getHours() + 1);
  }
  const shown = names.filter((n) => list.some((s) => s.name === n));
  const legend = shown
    .filter((n) => names.indexOf(n) < SERIES.length)
    .map((n) => ({ color: color(n), label: n }));
  if (legend.length < shown.length) legend.push({ color: OTHER, label: 'Andere Spiele' });
  const inMatch = (s: PlaySession, m: Match) =>
    m.startedAt !== null &&
    m.players.some((p) => p.personId === s.personId) &&
    m.startedAt < (s.endedAt ?? now) &&
    (m.finishedAt ?? now) > s.startedAt;

  return (
    <div className="chart" ref={ref}>
      <Legend items={legend} />
      {width > 0 && (
        <svg width={width} height={height} onPointerLeave={() => setHover(null)}>
          <title>Wer hat wann was gespielt</title>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={x(t)} x2={x(t)} y1={0} y2={height - 20} />
              <text x={x(t) + 3} y={height - 4}>
                {new Date(t).getHours() === 0
                  ? new Date(t).toLocaleDateString('de-DE', { weekday: 'short' })
                  : time(t)}
              </text>
            </g>
          ))}
          {rows.map((p, i) => (
            <g key={p.id}>
              {labelWidth > 0 && (
                <text x={0} y={i * rowH + rowH / 2} dominantBaseline="middle">
                  {[...displayName(p)].slice(0, Math.floor(labelWidth / 8)).join('')}
                </text>
              )}
              {list
                .filter((s) => s.personId === p.id)
                .map((s) => (
                  <rect
                    key={s.id}
                    x={x(s.startedAt)}
                    y={i * rowH + 5}
                    width={Math.max(3, x(s.endedAt ?? now) - x(s.startedAt) - 2)}
                    height={rowH - 10}
                    rx={3}
                    fill={color(s.name)}
                    onPointerEnter={() => setHover({ s, x: x(s.startedAt) })}
                  />
                ))}
            </g>
          ))}
        </svg>
      )}
      {hover && (
        <Tip x={hover.x} width={width}>
          <b>{hover.s.name}</b>
          <span>
            {displayName(people.find((p) => p.id === hover.s.personId) ?? { name: '?', nickname: null })},{' '}
            {time(hover.s.startedAt)} bis {hover.s.endedAt ? time(hover.s.endedAt) : 'jetzt'}
          </span>
          {matches.some((m) => inMatch(hover.s, m)) && <span>Mit Versus-Match in dieser Zeit</span>}
        </Tip>
      )}
    </div>
  );
}
