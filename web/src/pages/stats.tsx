import { displayName } from '../../../shared/util.ts';
import { HourColumns, PlayTimeBars, ScoreHistory, Timeline } from '../charts.tsx';
import { dayTime, duration } from '../format.ts';
import { useSlice } from '../live.ts';
import { AvatarRow, Empty, Section, useNow } from '../ui.tsx';
import { useTimeline } from './people.tsx';

export function StatsPage() {
  const stats = useSlice('stats');
  const people = useSlice('people');
  const sessions = useTimeline();
  const now = useNow(30_000);
  const name = (id: number) => {
    const p = people.find((x) => x.id === id);
    return p ? displayName(p) : '?';
  };
  const byTime = [...stats.people]
    .filter((p) => p.funMs + p.versusMs > 0)
    .sort((a, b) => b.funMs + b.versusMs - (a.funMs + a.versusMs));
  const byWins = [...stats.people]
    .filter((p) => p.matches > 0)
    .sort((a, b) => b.wins - a.wins || a.matches - b.matches);
  const longest = [...stats.people].sort((a, b) => b.longestMs - a.longestMs)[0];

  return (
    <>
      <h1>Statistik</h1>
      <dl className="facts big">
        <div>
          <dt>Zum Spaß gespielt</dt>
          <dd>{duration(stats.totalFunMs)}</dd>
        </div>
        <div>
          <dt>Im Versus gespielt</dt>
          <dd>{duration(stats.totalVersusMs)}</dd>
        </div>
        {stats.peak && (
          <div>
            <dt>Meiste gleichzeitig</dt>
            <dd>{stats.peak.players} Leute</dd>
            <small>{dayTime(stats.peak.at)}</small>
          </div>
        )}
        {longest && longest.longestMs > 0 && (
          <div>
            <dt>Längste Runde</dt>
            <dd>{duration(longest.longestMs)}</dd>
            <small>
              {name(longest.personId)}, {longest.longestGame}
            </small>
          </div>
        )}
      </dl>
      <Section title="Punkteverlauf">
        <ScoreHistory />
      </Section>
      <Section title="Wer hat wann was gespielt?">
        <Timeline sessions={sessions} now={now} />
      </Section>
      <div className="columns">
        <Section title="Meistgespielte Spiele">
          {stats.games.length === 0 && <Empty>Noch keine Spielzeit erfasst.</Empty>}
          <PlayTimeBars
            legend={stats.games.length > 0}
            rows={stats.games.slice(0, 10).map((g) => ({
              key: g.key,
              label: g.name,
              fun: g.funMs,
              versus: g.versusMs,
              detail: `${g.players} Leute`,
            }))}
          />
        </Section>
        <Section title="Spielzeit pro Person">
          {byTime.length === 0 && <Empty>Noch keine Spielzeit erfasst.</Empty>}
          <PlayTimeBars
            legend={byTime.length > 0}
            rows={byTime.map((p) => ({
              key: String(p.personId),
              label: name(p.personId),
              fun: p.funMs,
              versus: p.versusMs,
            }))}
          />
        </Section>
      </div>
      <Section title="Spielzeit pro Stunde">
        <HourColumns stats={stats} />
      </Section>
      <div className="columns">
        <Section title="Versus-Bilanz">
          {byWins.length === 0 ? (
            <Empty>Noch kein Match gespielt.</Empty>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Matches</th>
                  <th>Siege</th>
                  <th>Quote</th>
                  <th>MVP</th>
                </tr>
              </thead>
              <tbody>
                {byWins.map((p) => (
                  <tr key={p.personId}>
                    <td>{name(p.personId)}</td>
                    <td>{p.matches}</td>
                    <td>{p.wins}</td>
                    <td>{Math.round((p.wins / p.matches) * 100)} %</td>
                    <td>{p.mvps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
        <Section title="Unzertrennlich">
          {stats.duos.length === 0 && <Empty>Noch hat niemand länger zusammen gespielt.</Empty>}
          <ul className="duos">
            {stats.duos.map((d) => (
              <li key={`${d.a}-${d.b}`}>
                <AvatarRow ids={[d.a, d.b]} size={36} />
                <span>
                  <b>
                    {name(d.a)} und {name(d.b)}
                  </b>
                  <small>
                    {duration(d.ms)}, meist {d.game}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </>
  );
}
