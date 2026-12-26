import { Button, Field, serverNow, useExtension, useSlice } from '@lanton/web';
import { useEffect, useState } from 'react';
import type { Spin } from './server.ts';
import './style.css';

const COLORS = ['#1b64be', '#a8430f', '#00695c', '#8a2f5c', '#5b45b0', '#6b5200'];

function Wheel({ spin }: { spin: Spin }) {
  const n = spin.entries.length;
  const part = 360 / n;
  const target = 360 * 6 - (spin.winner + 0.5) * part;
  const [angle, setAngle] = useState(() => (serverNow() - spin.at > 7000 ? target : 0));
  useEffect(() => {
    const t = setTimeout(() => setAngle(target), 60);
    return () => clearTimeout(t);
  }, [target]);
  const point = (deg: number, r = 100) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${r * Math.cos(a)},${r * Math.sin(a)}`;
  };
  return (
    <div className="wheel">
      <svg viewBox="-104 -112 208 216" role="img" aria-label={`Glücksrad: ${spin.title}`}>
        <g style={{ transform: `rotate(${angle}deg)` }}>
          {spin.entries.map((e, i) => (
            <g key={i}>
              <path
                d={`M0,0L${point(i * part)}A100,100 0 ${part > 180 ? 1 : 0} 1 ${point((i + 1) * part)}z`}
                // The last piece must not have the same colour as the first one next to it.
                fill={COLORS[i === n - 1 && i % COLORS.length === 0 ? 3 : i % COLORS.length]}
                stroke="var(--bg)"
              />
              <text
                transform={`rotate(${(i + 0.5) * part - 90}) translate(94)`}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={Math.max(4, Math.min(11, 150 / n, 130 / Math.max(6, e.length)))}
              >
                {e}
              </text>
            </g>
          ))}
        </g>
        <path d="M-8,-111h16l-8,17z" fill="var(--ink)" />
      </svg>
    </div>
  );
}

export function Screen() {
  const { state } = useExtension<Spin>();
  if (!state) return <h1>Glücksrad</h1>;
  return (
    <div className="wheel-screen">
      <h1>{state.title || 'Glücksrad'}</h1>
      <Wheel key={state.id} spin={state} />
    </div>
  );
}

export function Admin() {
  const { state, act } = useExtension<Spin>();
  const people = useSlice('people');
  const presence = useSlice('presence');
  const games = useSlice('games');
  const teams = useSlice('teams');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const here = people.filter((p) => (presence[p.id]?.status ?? 'offline') !== 'offline');
  const fill = (names: string[], t: string) => {
    setText(names.join('\n'));
    setTitle(t);
  };
  const entries = text
    .split('\n')
    .map((e) => e.trim())
    .filter(Boolean);
  const names = (list: typeof people) => list.map((p) => p.nickname || p.name);
  return (
    <form className="form" onSubmit={(e) => e.preventDefault()}>
      <div className="choices">
        <Button small onClick={() => fill(names(here), 'Wer ist dran?')}>
          Alle, die da sind
        </Button>
        {teams.map((t) => (
          <Button key={t.id} small onClick={() => fill(names(here.filter((p) => p.teamId === t.id)), t.name)}>
            {t.name}
          </Button>
        ))}
        <Button
          small
          onClick={() =>
            fill(
              games.map((g) => g.name),
              'Was spielen wir?',
            )
          }
        >
          Alle Spiele
        </Button>
      </div>
      <Field label="Überschrift">
        <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Einträge, einer pro Zeile">
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <Button
        kind="primary"
        type="submit"
        disabled={entries.length < 2 || entries.length > 40}
        onClick={() => act('spin', { title, entries })}
      >
        Drehen
      </Button>
      {state && <Wheel key={state.id} spin={state} />}
    </form>
  );
}
