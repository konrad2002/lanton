import { useState } from 'react';
import { Link } from 'wouter';
import { displayName } from '../../../shared/util.ts';
import { relative } from '../format.ts';
import { act, useSlice } from '../live.ts';
import { Agenda, Announcements, MatchCard, MatchRow, MvpVote, useAgenda } from '../match.tsx';
import { AvatarRow, Button, Empty, GameArt, Modal, ScoreBoard, Section, useMyself, useNow } from '../ui.tsx';

export function Home() {
  const matches = useSlice('matches');
  const me = useSlice('me');
  const myself = useMyself();
  const extensions = useSlice('extensions');
  const settings = useSlice('settings');
  const agenda = useAgenda();
  const now = useNow(10_000);
  const running = matches.filter((m) => m.state === 'live' || m.state === 'lineup');
  const recent = matches
    .filter((m) => m.state === 'done')
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0));
  const toVote = me
    ? recent.filter((m) => now - (m.finishedAt ?? 0) < 30 * 60_000 && !me.mvpVotes[m.id]).slice(0, 1)
    : [];
  const myNext = agenda.find((a) => a.match?.players.some((p) => p.personId === me?.personId))?.match;

  return (
    <>
      <h1 className="event">{settings.eventName}</h1>
      <ScoreBoard />
      {!me && settings.guestCanCreate && (
        <Link href="/join" className="join-banner">
          <b>Mach mit</b>
          <span>Profil anlegen, abstimmen und auf dem Beamer auftauchen</span>
        </Link>
      )}
      <Announcements />
      {extensions
        .filter((x) => x.enabled && x.callout)
        .map((x) => (
          <Link key={x.id} href={`/x/${x.id}`} className="callout">
            <span>{x.icon}</span>
            <b>{x.callout}</b>
          </Link>
        ))}
      {running.map((m) => (
        <MatchCard key={m.id} match={m} />
      ))}
      {myNext?.scheduledAt && (
        <Link href={`/match/${myNext.id}`} className="callout">
          <span>🎯</span>
          <b>
            Du spielst {relative(myNext.scheduledAt, now)}: {myNext.title}
          </b>
        </Link>
      )}
      {toVote.map((m) => (
        <MvpVote key={m.id} match={m} />
      ))}
      <div className="columns">
        <div>
          <Section title="Als Nächstes" aside={<Link href="/program">Ganzes Programm</Link>}>
            <Agenda max={5} />
          </Section>
          {recent.length > 0 && (
            <Section title="Letzte Ergebnisse" aside={<Link href="/matches">Alle Matches</Link>}>
              {recent.slice(0, 3).map((m) => (
                <MatchRow key={m.id} match={m} />
              ))}
            </Section>
          )}
        </div>
        <Section title="Gerade gespielt" aside={myself && <PlayingControl />}>
          <NowPlayingList />
        </Section>
      </div>
    </>
  );
}

export function useGamesNow() {
  const playing = useSlice('playing');
  const games = useSlice('games');
  const groups = Map.groupBy(playing, (p) => (p.appId ? `a${p.appId}` : p.name.toLowerCase()));
  return [...groups.values()]
    .map((list) => {
      const first = list[0]!;
      const known = games.find(
        (g) =>
          (first.appId && g.steamAppId === first.appId) || g.name.toLowerCase() === first.name.toLowerCase(),
      );
      return {
        name: first.name,
        appId: first.appId,
        icon: known?.icon,
        ids: list.map((p) => p.personId),
        versus: list.some((p) => p.matchId !== null),
        since: Math.min(...list.map((p) => p.since)),
      };
    })
    .sort((a, b) => b.ids.length - a.ids.length);
}

export function NowPlayingList() {
  const groups = useGamesNow();
  if (groups.length === 0) return <Empty>Gerade spielt niemand etwas, das wir sehen können.</Empty>;
  return (
    <div className="now-playing">
      {groups.map((g) => (
        <div key={g.name}>
          <GameArt appId={g.appId} icon={g.icon} name={g.name} />
          <span>
            <b>{g.name}</b>
            {g.versus && <small>Teil eines Versus-Matches</small>}
          </span>
          <AvatarRow ids={g.ids} size={30} max={6} />
        </div>
      ))}
    </div>
  );
}

/** For Minecraft and everything else Steam does not know about. */
function PlayingControl() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const me = useMyself();
  const games = useSlice('games').filter((g) => g.kind !== 'quiz');
  const mine = useSlice('playing').find((p) => p.personId === me?.id && p.source === 'manual');
  if (mine)
    return (
      <Button small onClick={() => act('playing.stop')}>
        {mine.name} beenden
      </Button>
    );
  const start = async (input: { gameId: number } | { name: string }) => {
    await act('playing.start', input);
    setOpen(false);
  };
  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        Ich spiele …
      </Button>
      {open && (
        <Modal title={`Was spielst du, ${me ? displayName(me) : ''}?`} onClose={() => setOpen(false)}>
          <p>Steam-Spiele erkennen wir von allein. Das hier ist für alles andere.</p>
          <div className="choices">
            {games.map((g) => (
              <Button key={g.id} className="choice" onClick={() => start({ gameId: g.id })}>
                {g.icon} {g.name}
              </Button>
            ))}
          </div>
          <form
            className="inline"
            onSubmit={(e) => {
              e.preventDefault();
            }}
          >
            <input
              value={name}
              maxLength={60}
              placeholder="Anderes Spiel"
              aria-label="Anderes Spiel"
              onChange={(e) => setName(e.target.value)}
            />
            <Button kind="primary" disabled={!name.trim()} onClick={() => start({ name: name.trim() })}>
              Los
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
