import { Link } from 'wouter';
import type { Match, ScheduleItem } from '../../shared/types.ts';
import { displayName, formatLabel } from '../../shared/util.ts';
import { dayTime, points, relative } from './format.ts';
import { act, useSlice } from './live.ts';
import {
  Avatar,
  AvatarRow,
  Button,
  Countdown,
  cx,
  GameArt,
  STATE_LABEL,
  sideOf,
  teamVars,
  useGame,
  useNow,
} from './ui.tsx';

/** One match as a line: used in lists. */
export function MatchRow({ match: m }: { match: Match }) {
  const teams = useSlice('teams');
  const game = useGame(m.gameId);
  const winner = teams.find((t) => t.id === m.winnerTeamId);
  const at = m.state === 'done' ? m.finishedAt : m.scheduledAt;
  return (
    <Link href={`/match/${m.id}`} className={cx('match-row', m.state)} style={winner && teamVars(winner)}>
      <GameArt appId={game?.steamAppId ?? null} icon={game?.icon} name={game?.name ?? m.title} />
      <span className="what">
        <b>{m.title}</b>
        <small>
          {[at && dayTime(at), formatLabel(m), m.location].filter(Boolean).join(', ')}
          {m.state === 'cancelled' && ', abgesagt'}
        </small>
      </span>
      {m.state === 'done' || m.state === 'live' ? (
        <span className="result num">
          {teams.map((t, i) => (
            <span key={t.id} className={cx(m.winnerTeamId === t.id && 'won')} style={teamVars(t)}>
              {i > 0 && <em>:</em>}
              {points(m.scores[t.id] ?? 0)}
            </span>
          ))}
        </span>
      ) : (
        <AvatarRow ids={m.players.map((p) => p.personId)} size={26} max={4} />
      )}
      <span className="worth">
        {points(m.points)}
        <small>Pkt.</small>
      </span>
    </Link>
  );
}

/** Both teams facing each other, with players and score. */
export function Versus({ match: m, big = false }: { match: Match; big?: boolean }) {
  const teams = useSlice('teams');
  const people = useSlice('people');
  const showScore = m.state === 'live' || m.state === 'done';
  const most = Math.max(1, ...teams.map((t) => sideOf(m, t.id).length));
  // On the projector everybody fits in one row, however many there are.
  const size = Math.min(9, Math.max(2.6, 34 / most - 1.4));
  return (
    <div className={cx('versus', big && 'big')}>
      {teams.map((t) => {
        const ids = sideOf(m, t.id);
        return (
          <div
            key={t.id}
            className={cx(m.state === 'done' && m.winnerTeamId !== null && m.winnerTeamId !== t.id && 'lost')}
            style={teamVars(t)}
          >
            <span className="team">{t.name}</span>
            {showScore && <b className="score">{points(m.scores[t.id] ?? 0)}</b>}
            <span className="players">
              {ids.map((id) => {
                const p = people.find((x) => x.id === id);
                return (
                  <span key={id}>
                    <Avatar person={p} size={big ? `calc(var(--u) * ${size})` : 44} />
                    <em style={big ? { maxWidth: `calc(var(--u) * ${size + 1})` } : undefined}>
                      {p ? displayName(p) : '?'}
                    </em>
                  </span>
                );
              })}
              {ids.length === 0 && (
                <em className="open">{m.teamSize === 0 ? 'Das ganze Team' : 'Aufstellung offen'}</em>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function MatchCard({ match: m }: { match: Match }) {
  const game = useGame(m.gameId);
  return (
    <article className="match-card">
      <Link href={`/match/${m.id}`}>
        <header>
          <span className={cx('state', m.state)}>{STATE_LABEL[m.state]}</span>
          <b>{m.title}</b>
          <small>
            {[game?.name !== m.title && game?.name, formatLabel(m), m.location, `${points(m.points)} Punkte`]
              .filter(Boolean)
              .join(', ')}
          </small>
        </header>
        <Versus match={m} />
      </Link>
    </article>
  );
}

export function MvpVote({ match: m }: { match: Match }) {
  const me = useSlice('me');
  const people = useSlice('people');
  const settings = useSlice('settings');
  const votes = useSlice('mvp')[m.id] ?? {};
  if (m.state !== 'done' || !settings.mvpVoting || m.players.length === 0) return null;
  const mine = me?.mvpVotes[m.id];
  return (
    <div className="mvp">
      <h3>Wer war MVP bei „{m.title}“?</h3>
      <div>
        {m.players.map(({ personId }) => {
          const p = people.find((x) => x.id === personId);
          if (!p) return null;
          return (
            <Button
              key={personId}
              className={cx('pick', mine === personId && 'on')}
              disabled={!me || personId === me.personId}
              aria-pressed={mine === personId}
              onClick={() => act('mvp.vote', { matchId: m.id, personId })}
            >
              <Avatar person={p} size={36} />
              <span>{displayName(p)}</span>
              {(votes[personId] ?? 0) > 0 && <b className="num">{votes[personId]}</b>}
            </Button>
          );
        })}
      </div>
      {!me && <small>Zum Abstimmen brauchst du ein Profil.</small>}
    </div>
  );
}

type AgendaItem = { at: number; key: string } & (
  | { match: Match; item?: undefined }
  | { item: ScheduleItem; match?: undefined }
);

/** Planned matches and the general programme in one list. */
export function useAgenda(): AgendaItem[] {
  const matches = useSlice('matches');
  const schedule = useSlice('schedule');
  const now = useNow(30_000);
  return [
    ...matches
      .filter((m) => m.state === 'planned' && m.scheduledAt)
      .map((match) => ({ at: match.scheduledAt!, key: `m${match.id}`, match })),
    ...schedule
      .filter((s) => s.at + (s.minutes ?? 30) * 60_000 > now)
      .map((item) => ({ at: item.at, key: `s${item.id}`, item })),
  ].sort((a, b) => a.at - b.at);
}

export function Agenda({ max = 100 }: { max?: number }) {
  const list = useAgenda();
  const now = useNow(15_000);
  if (list.length === 0) return <p className="empty">Gerade ist nichts geplant.</p>;
  return (
    <ol className="agenda">
      {list.slice(0, max).map((a) => (
        <li key={a.key}>
          <time>
            {dayTime(a.at, now)}
            <small>{relative(a.at, now)}</small>
          </time>
          {a.match ? (
            <Link href={`/match/${a.match.id}`}>
              <b>{a.match.title}</b>
              <small>
                Versus, {formatLabel(a.match)}, {points(a.match.points)} Punkte
              </small>
            </Link>
          ) : (
            <span>
              <b>
                {a.item.icon} {a.item.title}
              </b>
              {a.item.location && <small>{a.item.location}</small>}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

export function Announcements() {
  const list = useSlice('announcements').filter((a) => a.active);
  const now = useNow(5000);
  const shown = list.filter((a) => !a.countdownTo || a.countdownTo > now - 5 * 60_000);
  if (shown.length === 0) return null;
  return (
    <div className="announcements">
      {shown.slice(0, 3).map((a) => (
        <p key={a.id}>
          <span>{a.text}</span>
          {a.countdownTo && <Countdown to={a.countdownTo} />}
        </p>
      ))}
    </div>
  );
}
