import { Avatar, Button, cx, Empty, Field, useExtension, useSlice } from '@lanton/web';
import { useState } from 'react';
import { champion, roundName, type Tournament } from './logic.ts';
import './style.css';

function Bracket({
  t,
  from = 0,
  onPick,
}: {
  t: Tournament;
  from?: number;
  onPick?: (round: number, index: number, winner: number | null) => void;
}) {
  const people = useSlice('people');
  const side = (entry: number | null, round: number, index: number) => {
    const slot = t.rounds[round]![index]!;
    const ids = entry === null ? [] : t.entries[entry]!;
    const names = ids.map((id) => people.find((p) => p.id === id)).map((p) => p?.nickname || p?.name || '?');
    const content = (
      <>
        {ids[0] !== undefined && <Avatar person={people.find((p) => p.id === ids[0])} size="1.7em" />}
        <span>{names.join(', ') || (round === 0 ? 'Freilos' : 'offen')}</span>
      </>
    );
    const cls = cx(
      'side',
      slot.winner !== null && (slot.winner === entry ? 'won' : 'out'),
      entry === null && 'none',
    );
    return onPick && slot.a !== null && slot.b !== null ? (
      <button
        type="button"
        className={cls}
        onClick={() => onPick(round, index, slot.winner === entry ? null : entry)}
      >
        {content}
      </button>
    ) : (
      <div className={cls}>{content}</div>
    );
  };
  return (
    <div className="bracket">
      {t.rounds.map(
        (slots, r) =>
          r >= from && (
            <div key={r}>
              <h3>{roundName(slots.length)}</h3>
              <div>
                {slots.map((s, i) => (
                  <div key={i} className="duel">
                    {side(s.a, r, i)}
                    {side(s.b, r, i)}
                  </div>
                ))}
              </div>
            </div>
          ),
      )}
    </div>
  );
}

export function Guest() {
  const { state } = useExtension<Tournament[]>();
  return (
    <>
      <h1>Turniere</h1>
      {state?.map((t) => (
        <section key={t.id} className="section">
          <header>
            <h2>{t.title}</h2>
          </header>
          <Bracket t={t} />
        </section>
      ))}
      {!state?.length && <Empty>Gerade läuft kein Turnier.</Empty>}
    </>
  );
}

export function Screen() {
  const { state } = useExtension<Tournament[]>();
  const t = state?.find((x) => champion(x) === null) ?? state?.[0];
  if (!t) return <h1>Kein Turnier</h1>;
  // Rounds that are over make room, and the text shrinks until the first shown round fits.
  const open = t.rounds.findIndex((r) => r.some((x) => x.winner === null));
  const from = open < 0 ? Math.max(0, t.rounds.length - 3) : open;
  const size = Math.min(2, 30 / (t.rounds[from]!.length * 4.3));
  return (
    <>
      <h1>{t.title}</h1>
      <div className="bracket-screen" style={{ fontSize: `calc(var(--u) * ${size})` }}>
        <Bracket t={t} from={from} />
      </div>
    </>
  );
}

export function Admin() {
  const { state, act } = useExtension<Tournament[]>();
  const people = useSlice('people');
  const presence = useSlice('presence');
  const [title, setTitle] = useState('');
  const [size, setSize] = useState(1);
  const [picked, setPicked] = useState<number[]>(() =>
    people.filter((p) => (presence[p.id]?.status ?? 'offline') !== 'offline').map((p) => p.id),
  );
  return (
    <>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Name des Turniers">
          <input
            value={title}
            maxLength={60}
            placeholder="z. B. Tetris-Cup"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field
          label="Leute pro Gruppe"
          hint="Gruppen werden zufällig gebildet. Teams aus dem Versus spielen keine Rolle."
        >
          <select value={size} onChange={(e) => setSize(Number(e.target.value))}>
            {[1, 2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? 'Jeder für sich' : `${n}er-Gruppen`}
              </option>
            ))}
          </select>
        </Field>
        <div className="choices">
          {people.map((p) => {
            const on = picked.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                className={cx('choice', on && 'on')}
                aria-pressed={on}
                onClick={() => setPicked(on ? picked.filter((x) => x !== p.id) : [...picked, p.id])}
              >
                {p.nickname || p.name}
              </button>
            );
          })}
        </div>
        <Button
          kind="primary"
          type="submit"
          disabled={!title.trim() || picked.length < 2}
          onClick={async () => {
            await act('create', { title, people: picked, size });
            setTitle('');
          }}
        >
          Auslosen
        </Button>
      </form>
      {state?.map((t) => (
        <section key={t.id} className="section">
          <header>
            <h2>{t.title}</h2>
            <Button
              small
              kind="quiet"
              confirm={`${t.title} löschen?`}
              onClick={() => act('delete', { id: t.id })}
            >
              Löschen
            </Button>
          </header>
          <p>Tippe an, wer gewonnen hat. Noch einmal tippen nimmt das Ergebnis zurück.</p>
          <Bracket
            t={t}
            onPick={(round, index, winner) => void act('winner', { id: t.id, round, index, winner })}
          />
        </section>
      ))}
    </>
  );
}
