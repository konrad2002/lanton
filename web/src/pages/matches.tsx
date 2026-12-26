import { useState } from 'react';
import type { Match } from '../../../shared/types.ts';
import { displayName, formatLabel } from '../../../shared/util.ts';
import { dayTime, points } from '../format.ts';
import { useSlice } from '../live.ts';
import { MatchCard, MatchRow, MvpVote, Versus } from '../match.tsx';
import { cx, Empty, ScoreBoard, Section, STATE_LABEL, useGame, usePerson } from '../ui.tsx';

export function Matches() {
  const matches = useSlice('matches');
  const adjustments = useSlice('adjustments');
  const teams = useSlice('teams');
  const [game, setGame] = useState<number | null>(null);
  const games = useSlice('games').filter((g) => matches.some((m) => m.gameId === g.id));
  const of = (...states: Match['state'][]) =>
    matches.filter((m) => states.includes(m.state) && (game === null || m.gameId === game));
  const running = of('live', 'lineup');
  const planned = of('planned');
  const ideas = of('idea');
  const done = of('done').sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));

  return (
    <>
      <h1>Versus</h1>
      <ScoreBoard />
      {games.length > 1 && (
        <div className="filter">
          {[null, ...games].map((g) => (
            <button
              key={g?.id ?? 0}
              type="button"
              className={cx(game === (g?.id ?? null) && 'on')}
              aria-pressed={game === (g?.id ?? null)}
              onClick={() => setGame(g?.id ?? null)}
            >
              {g ? `${g.icon} ${g.name}` : 'Alle Spiele'}
            </button>
          ))}
        </div>
      )}
      {running.map((m) => (
        <MatchCard key={m.id} match={m} />
      ))}
      <Section title="Kommt noch" aside={<span>{planned.length}</span>}>
        {planned.map((m) => (
          <MatchRow key={m.id} match={m} />
        ))}
        {planned.length === 0 && <Empty>Es ist kein weiteres Match geplant.</Empty>}
      </Section>
      <Section title="Schon gespielt" aside={<span>{done.length}</span>}>
        {done.map((m) => (
          <MatchRow key={m.id} match={m} />
        ))}
        {done.length === 0 && <Empty>Das erste Match steht noch aus.</Empty>}
      </Section>
      {ideas.length > 0 && (
        <Section title="Ideen">
          {ideas.map((m) => (
            <MatchRow key={m.id} match={m} />
          ))}
        </Section>
      )}
      {adjustments.length > 0 && (
        <Section title="Extrapunkte">
          <ul className="list">
            {adjustments.map((a) => (
              <li key={a.id}>
                <b className="num">
                  {a.points > 0 ? '+' : ''}
                  {points(a.points)}
                </b>{' '}
                {teams.find((t) => t.id === a.teamId)?.name}: {a.reason}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

export function MatchPage({ id }: { id: number }) {
  const match = useSlice('matches').find((m) => m.id === id);
  const game = useGame(match?.gameId);
  const mvp = usePerson(match?.mvpId);
  if (!match) return <Empty>Dieses Match gibt es nicht mehr.</Empty>;
  const facts: [string, string | null | undefined][] = [
    ['Spiel', game && `${game.icon} ${game.name}`],
    ['Format', formatLabel(match) + (match.bestOf > 1 ? `, Best of ${match.bestOf}` : '')],
    ['Wert', `${points(match.points)} Punkte`],
    ['Geplant', match.scheduledAt && dayTime(match.scheduledAt)],
    ['Beendet', match.finishedAt && dayTime(match.finishedAt)],
    ['Ort', match.location],
    ['MVP', mvp && displayName(mvp)],
  ].filter((f): f is [string, string] => Boolean(f[1]));
  return (
    <>
      <span className={cx('state', match.state)}>{STATE_LABEL[match.state]}</span>
      <h1>{match.title}</h1>
      <Versus match={match} />
      <dl className="facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {match.note && <p className="prose">{match.note}</p>}
      <MvpVote match={match} />
      {game?.rules && (
        <Section title="Regeln">
          <p className="prose">{game.rules}</p>
        </Section>
      )}
    </>
  );
}
