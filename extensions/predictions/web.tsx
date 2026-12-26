import {
  Avatar,
  Button,
  cx,
  dayTime,
  Empty,
  Section,
  teamVars,
  useExtension,
  useMyself,
  useSlice,
} from '@lanton/web';
import type { PublicState } from './server.ts';
import './style.css';

const usePredictions = () => useExtension<PublicState, Record<string, number>>();

function Table({ max }: { max: number }) {
  const { state } = usePredictions();
  const people = useSlice('people');
  if (!state?.ranking.length) return <Empty>Die Wertung beginnt mit dem ersten getippten Ergebnis.</Empty>;
  return (
    <ol className="tip-rank">
      {state.ranking.slice(0, max).map((r) => {
        const p = people.find((x) => x.id === r.personId);
        return (
          <li key={r.personId}>
            <Avatar person={p} size="2.2em" />
            <span>
              {p?.nickname || p?.name}
              <small>
                {r.right} von {r.total} richtig
              </small>
            </span>
            <b>{r.points}</b>
          </li>
        );
      })}
    </ol>
  );
}

export function Guest() {
  const { state, mine, act } = usePredictions();
  const me = useMyself();
  const teams = useSlice('teams');
  const matches = useSlice('matches');
  const open = matches.filter((m) => m.state === 'planned' || m.state === 'lineup');
  const closed = matches.filter(
    (m) => (m.state === 'live' || m.state === 'done') && mine?.[m.id] !== undefined,
  );
  const choices = [...teams, { id: 0, name: 'Unentschieden', color: '#6b7078' }];
  return (
    <>
      <h1>Tippspiel</h1>
      <p>Tippen geht bis zum Start eines Matches. Liegen wenige richtig, gibt es mehr Tipppunkte.</p>
      {!me && (
        <p>
          <a href="/join">Leg zuerst ein Profil an</a>, um mitzutippen.
        </p>
      )}
      {open.map((m) => (
        <div key={m.id} className="tip-match">
          <b>{m.title}</b>
          {m.scheduledAt && <small>{dayTime(m.scheduledAt)}</small>}
          <div className="choices">
            {choices.map((t) => (
              <Button
                key={t.id}
                className={cx('choice', mine?.[m.id] === t.id && 'on')}
                aria-pressed={mine?.[m.id] === t.id}
                style={teamVars(t)}
                disabled={!me}
                onClick={() => act('tip', { matchId: m.id, teamId: t.id })}
              >
                {t.name}
              </Button>
            ))}
          </div>
        </div>
      ))}
      {open.length === 0 && <Empty>Gerade gibt es kein Match zum Tippen.</Empty>}
      <Section title="Rangliste">
        <Table max={30} />
      </Section>
      {closed.length > 0 && (
        <Section title="Deine Tipps">
          <ul className="list">
            {closed.map((m) => {
              const tip = choices.find((t) => t.id === mine?.[m.id]);
              const right = m.state === 'done' && (m.winnerTeamId ?? 0) === tip?.id;
              return (
                <li key={m.id}>
                  <b>{m.title}</b>: {tip?.name ?? '?'}
                  {m.state === 'done' ? (right ? ', richtig' : ', daneben') : ', läuft noch'}
                </li>
              );
            })}
          </ul>
        </Section>
      )}
      {!state && <Empty>Lädt …</Empty>}
    </>
  );
}

export function Screen() {
  const { state } = usePredictions();
  const teams = useSlice('teams');
  const matches = useSlice('matches');
  const current = matches.find((m) => m.state === 'live' && state?.counts[m.id]);
  const counts = current ? state!.counts[current.id]! : {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <>
      <h1>Tippspiel</h1>
      {current && (
        <p className="tip-now">
          Bei „{current.title}“ tippen{' '}
          {teams
            .filter((t) => counts[t.id])
            .map((t) => `${Math.round((counts[t.id]! / total) * 100)} % auf ${t.name}`)
            .join(', ') || 'alle auf Unentschieden'}
          .
        </p>
      )}
      <div className="tip-screen">
        <Table max={current ? 6 : 8} />
      </div>
    </>
  );
}
