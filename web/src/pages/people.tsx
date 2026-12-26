import { useEffect, useState } from 'react';
import { ACHIEVEMENTS, type PlaySession } from '../../../shared/types.ts';
import { attendsOn, displayName, eventDays } from '../../../shared/util.ts';
import { Timeline } from '../charts.tsx';
import { duration, points, relative } from '../format.ts';
import { act, reconnect, useSlice } from '../live.ts';
import { MatchRow } from '../match.tsx';
import { drawCard } from '../recap-card.ts';
import {
  Avatar,
  Button,
  Empty,
  PersonLine,
  PRESENCE_LABEL,
  Section,
  teamVars,
  useNow,
  usePerson,
  useTeam,
} from '../ui.tsx';

export function People() {
  const people = useSlice('people');
  const teams = useSlice('teams');
  const presence = useSlice('presence');
  const playing = useSlice('playing');
  const now = useNow(30_000);
  const rank = { online: 0, idle: 1, offline: 2 };
  const status = (id: number) => presence[id]?.status ?? 'offline';
  const groups = [...teams, null]
    .map((t) => ({
      team: t,
      list: people
        .filter((p) => p.teamId === (t?.id ?? null))
        .sort((a, b) => rank[status(a.id)] - rank[status(b.id)]),
    }))
    .filter((g) => g.team || g.list.length > 0);
  const here = people.filter((p) => status(p.id) !== 'offline').length;
  return (
    <>
      <h1>Leute</h1>
      <p>
        {here} von {people.length} sind gerade da.
      </p>
      <div className="columns">
        {groups.map(({ team, list }) => (
          <section key={team?.id ?? 0} className="team-list" style={teamVars(team ?? undefined)}>
            <h2>
              {team?.name ?? 'Noch ohne Team'} <span>{list.length}</span>
            </h2>
            {list.map((p) => {
              const game = playing.find((x) => x.personId === p.id);
              return (
                <PersonLine key={p.id} person={p}>
                  {game
                    ? `spielt ${game.name}`
                    : attendsOn(p, now) || status(p.id) !== 'offline'
                      ? PRESENCE_LABEL[status(p.id)]
                      : 'heute nicht dabei'}
                </PersonLine>
              );
            })}
            {list.length === 0 && <Empty>Hier ist noch Platz.</Empty>}
          </section>
        ))}
      </div>
    </>
  );
}

export function useTimeline(): PlaySession[] {
  const [sessions, setSessions] = useState<PlaySession[]>([]);
  const playing = useSlice('playing');
  useEffect(() => {
    let current = true;
    fetch('/api/timeline')
      .then((r) => r.json())
      .then((list) => current && Array.isArray(list) && setSessions(list))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [playing]);
  return sessions;
}

export function PersonPage({ id }: { id: number }) {
  const person = usePerson(id);
  const team = useTeam(person?.teamId);
  const me = useSlice('me');
  const settings = useSlice('settings');
  const presence = useSlice('presence')[id];
  const playing = useSlice('playing').find((p) => p.personId === id);
  const stats = useSlice('stats').people.find((p) => p.personId === id);
  const earned = useSlice('achievements').filter((a) => a.personId === id);
  const matches = useSlice('matches').filter((m) => m.players.some((p) => p.personId === id));
  const sessions = useTimeline();
  const now = useNow(30_000);
  if (!person) return <Empty>Diese Person gibt es nicht mehr.</Empty>;
  const mine = me?.personId === id;
  const days = eventDays(settings);
  const missing = days.filter((d) => person.days.length > 0 && !person.days.includes(d));

  return (
    <>
      <header className="profile" style={teamVars(team)}>
        <Avatar person={person} size={112} presence />
        <div>
          <h1>{displayName(person)}</h1>
          <p>
            {[person.nickname && person.name, team?.name].filter(Boolean).join(', ')}
            <br />
            {playing
              ? `Spielt gerade ${playing.name}`
              : `${PRESENCE_LABEL[presence?.status ?? 'offline']}${presence?.since ? `, ${relative(presence.since, now)}` : ''}`}
          </p>
          {missing.length > 0 && missing.length < days.length && (
            <p>
              Dabei am{' '}
              {person.days
                .map((d) => new Date(`${d}T12:00`).toLocaleDateString('de-DE', { weekday: 'long' }))
                .join(' und ')}
            </p>
          )}
        </div>
      </header>
      {mine && (
        <div className="own">
          <p>
            Code für dein zweites Gerät: <b className="num">{me.linkCode}</b>
          </p>
          <Button
            small
            confirm="Dieses Gerät vom Profil trennen? Du brauchst danach den Code, um dich wieder zu verbinden."
            onClick={async () => {
              await act('device.forget');
              reconnect();
            }}
          >
            Gerät trennen
          </Button>
        </div>
      )}
      {stats && (
        <dl className="facts">
          {(
            [
              ['Matches', stats.matches],
              ['Siege', stats.wins],
              ['Punkte geholt', points(stats.pointsWon)],
              ['MVP', stats.mvps],
              ['Zum Spaß gespielt', duration(stats.funMs)],
              ['Lieblingsspiel', stats.topGame],
              ['Längste Runde', stats.longestMs > 0 && duration(stats.longestMs)],
            ] as [string, string | number | false | null][]
          )
            .filter(([, v]) => v !== null && v !== false)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
      )}
      <Section title="Erfolge" aside={<span>{`${earned.length} von ${ACHIEVEMENTS.length}`}</span>}>
        <div className="achievements">
          {ACHIEVEMENTS.map((a) => {
            const got = earned.some((e) => e.key === a.key);
            return (
              <div key={a.key} className={got ? 'got' : 'missing'}>
                <span>{a.icon}</span>
                <b>{a.title}</b>
                <small>{a.text}</small>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Spielzeit">
        <Timeline sessions={sessions} now={now} only={id} />
      </Section>
      <Section title="Matches">
        {matches.map((m) => (
          <MatchRow key={m.id} match={m} />
        ))}
        {matches.length === 0 && <Empty>Noch bei keinem Match aufgestellt.</Empty>}
      </Section>
      {stats && (
        <Button
          onClick={() =>
            drawCard({ person, team, stats, eventName: settings.eventName, earned: earned.map((e) => e.key) })
          }
        >
          Karte als Bild speichern
        </Button>
      )}
    </>
  );
}
