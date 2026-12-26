import qrcode from 'qrcode-generator';
import { type ReactNode, useMemo } from 'react';
import { ACHIEVEMENTS } from '../../../shared/types.ts';
import { displayName, formatLabel } from '../../../shared/util.ts';
import { PlayTimeBars, ScoreHistory } from '../charts.tsx';
import { ExtensionView } from '../extension.tsx';
import { dayTime, duration, points, relative } from '../format.ts';
import { useSlice } from '../live.ts';
import { useAgenda, Versus } from '../match.tsx';
import { useGamesNow } from '../pages/home.tsx';
import { Avatar, AvatarRow, GameArt, STATE_LABEL, Tug, teamVars, useGame, useNow } from '../ui.tsx';

export const SCENE_NAMES: Record<string, string> = {
  score: 'Punktestand',
  next: 'Als Nächstes',
  playing: 'Gerade gespielt',
  people: 'Wer ist da',
  history: 'Punkteverlauf',
  toplist: 'Bestenliste',
  games: 'Meistgespielt',
  achievements: 'Erfolge',
  join: 'Mitmachen (QR-Code)',
};

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="scene">
      <h1>{title}</h1>
      <div className="scene-body">{children}</div>
    </div>
  );
}

function ScoreScene() {
  const teams = useSlice('teams');
  const score = useSlice('score');
  const matches = useSlice('matches').filter((m) => m.state === 'done');
  return (
    <div className="scene score-scene">
      <div className="halves">
        {teams.map((t) => (
          <div key={t.id} style={teamVars(t)}>
            <span>{t.name}</span>
            <b>{points(score.totals[t.id] ?? 0)}</b>
            <small>
              {score.wins[t.id] ?? 0} {score.wins[t.id] === 1 ? 'Sieg' : 'Siege'}
            </small>
          </div>
        ))}
      </div>
      <Tug />
      <p>
        {matches.length} {matches.length === 1 ? 'Match' : 'Matches'} gespielt
        {score.open > 0 && `, noch ${points(score.open)} Punkte zu holen`}
      </p>
    </div>
  );
}

function MatchScene({ id }: { id: number }) {
  const m = useSlice('matches').find((x) => x.id === id);
  const game = useGame(m?.gameId);
  if (!m) return null;
  return (
    <div className="scene match-scene">
      <header>
        <span className={`state ${m.state}`}>{STATE_LABEL[m.state]}</span>
        <h1>{m.title}</h1>
        <p>
          {[
            game && game.name !== m.title && game.name,
            formatLabel(m),
            m.bestOf > 1 && `Best of ${m.bestOf}`,
            `${points(m.points)} Punkte`,
            m.location,
          ]
            .filter(Boolean)
            .join(', ')}
        </p>
      </header>
      <Versus match={m} big />
    </div>
  );
}

function NextScene() {
  const now = useNow(5000);
  const list = useAgenda().slice(0, 5);
  return (
    <Frame title="Als Nächstes">
      <ol className="big-agenda">
        {list.map((a) => (
          <li key={a.key}>
            <time>{dayTime(a.at, now)}</time>
            <span>
              <b>{a.match ? a.match.title : `${a.item.icon} ${a.item.title}`}</b>
              <small>
                {a.match
                  ? `Versus, ${formatLabel(a.match)}, ${points(a.match.points)} Punkte`
                  : a.item.location}
              </small>
            </span>
            <em>{relative(a.at, now)}</em>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function PlayingScene() {
  const groups = useGamesNow().slice(0, 6);
  return (
    <Frame title="Gerade gespielt">
      <div className={groups.length > 3 ? 'big-games many' : 'big-games'} data-count={groups.length}>
        {groups.map((g) => (
          <div key={g.name}>
            <GameArt appId={g.appId} icon={g.icon} name={g.name} />
            <b>{g.name}</b>
            <AvatarRow ids={g.ids} size={`calc(var(--u) * ${groups.length > 3 ? 3.4 : 4.6})`} max={7} />
          </div>
        ))}
      </div>
    </Frame>
  );
}

function PeopleScene() {
  const people = useSlice('people');
  const presence = useSlice('presence');
  const teams = useSlice('teams');
  const here = people.filter((p) => (presence[p.id]?.status ?? 'offline') !== 'offline');
  return (
    <Frame title={`${here.length} von ${people.length} sind da`}>
      <div className="big-people">
        {[...teams, null].map((t) => {
          const list = people.filter((p) => p.teamId === (t?.id ?? null));
          if (list.length === 0) return null;
          return (
            <div key={t?.id ?? 0} style={teamVars(t ?? undefined)}>
              <h2>{t?.name ?? 'Noch ohne Team'}</h2>
              <div>
                {list.map((p) => (
                  <span key={p.id} className={presence[p.id]?.status ?? 'offline'}>
                    <Avatar person={p} size={`calc(var(--u) * ${people.length > 24 ? 5 : 7})`} presence />
                    <em>{displayName(p)}</em>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </Frame>
  );
}

function HistoryScene() {
  return (
    <Frame title="So lief es bisher">
      <ScoreHistory big height={innerHeight * 0.5} />
    </Frame>
  );
}

function ToplistScene() {
  const people = useSlice('people');
  const list = [...useSlice('stats').people]
    .filter((p) => p.matches > 0)
    .sort((a, b) => b.pointsWon - a.pointsWon || b.wins - a.wins || a.matches - b.matches)
    .slice(0, 8);
  return (
    <Frame title="Wer holt die Punkte?">
      <ol className="toplist">
        {list.map((s) => {
          const p = people.find((x) => x.id === s.personId);
          return (
            <li key={s.personId}>
              <Avatar person={p} size="calc(var(--u) * 5)" />
              <b>{p && displayName(p)}</b>
              <small>
                {s.wins} von {s.matches} gewonnen{s.mvps > 0 && `, ${s.mvps}× MVP`}
              </small>
              <strong>{points(s.pointsWon)}</strong>
            </li>
          );
        })}
      </ol>
    </Frame>
  );
}

function GamesScene() {
  const stats = useSlice('stats');
  return (
    <Frame title={`${duration(stats.totalFunMs + stats.totalVersusMs)} zusammen gespielt`}>
      <PlayTimeBars
        rows={stats.games
          .slice(0, 7)
          .map((g) => ({ key: g.key, label: g.name, fun: g.funMs, versus: g.versusMs }))}
      />
    </Frame>
  );
}

function AchievementsScene() {
  const people = useSlice('people');
  const list = useSlice('achievements').slice(0, 6);
  return (
    <Frame title="Frisch verdient">
      <div className="big-achievements">
        {list.map((e) => {
          const a = ACHIEVEMENTS.find((x) => x.key === e.key);
          const p = people.find((x) => x.id === e.personId);
          if (!a || !p) return null;
          return (
            <div key={`${e.personId}${e.key}`}>
              <span>{a.icon}</span>
              <div>
                <b>{displayName(p)}</b>
                <em>{a.title}</em>
                <small>{a.text}</small>
              </div>
            </div>
          );
        })}
      </div>
    </Frame>
  );
}

export function QrCode({ text }: { text: string }) {
  const path = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x},${y}h1v1h-1z`;
    return { d, n };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`-3 -3 ${path.n + 6} ${path.n + 6}`}
      role="img"
      aria-label={`QR-Code zu ${text}`}
    >
      <rect x="-3" y="-3" width="100%" height="100%" fill="#fff" />
      <path d={path.d} fill="#000" shapeRendering="crispEdges" />
    </svg>
  );
}

/** What phones should open: the configured address, else the server's own, else where we are. */
export function useJoinUrl(): string {
  const { joinUrl } = useSlice('settings');
  const { lanUrl } = useSlice('screen');
  return joinUrl || lanUrl || location.origin;
}

function JoinScene() {
  const url = useJoinUrl();
  return (
    <div className="scene join-scene">
      <div>
        <h1>Mach mit</h1>
        <p>Im WLAN sein, Code scannen, Profil anlegen.</p>
        <b>{url.replace(/^https?:\/\//, '')}</b>
      </div>
      <QrCode text={`${url}/join`} />
    </div>
  );
}

const SCENES: Record<string, () => ReactNode> = {
  score: ScoreScene,
  next: NextScene,
  playing: PlayingScene,
  people: PeopleScene,
  history: HistoryScene,
  toplist: ToplistScene,
  games: GamesScene,
  achievements: AchievementsScene,
  join: JoinScene,
};

export function Scene({ id }: { id: string }) {
  if (id.startsWith('match:')) return <MatchScene id={Number(id.slice(6))} />;
  if (id.startsWith('ext:')) {
    return (
      <div className="scene">
        <ExtensionView id={id.slice(4)} part="Screen" fallback={<ScoreScene />} />
      </div>
    );
  }
  const View = SCENES[id] ?? ScoreScene;
  return <View />;
}

/** Scenes without content are left out of the rotation. */
export function useHasContent(): (id: string) => boolean {
  const agenda = useAgenda();
  const playing = useSlice('playing');
  const people = useSlice('people');
  const score = useSlice('score');
  const stats = useSlice('stats');
  const achievements = useSlice('achievements');
  const extensions = useSlice('extensions');
  return (id) => {
    switch (id) {
      case 'next':
        return agenda.length > 0;
      case 'playing':
        return playing.length > 0;
      case 'people':
        return people.length > 0;
      case 'history':
        return score.history.length > 1;
      case 'toplist':
        return stats.people.some((p) => p.matches > 0);
      case 'games':
        return stats.games.length > 0;
      case 'achievements':
        return achievements.length > 0;
      default:
        return !id.startsWith('ext:') || extensions.some((x) => `ext:${x.id}` === id && x.enabled);
    }
  };
}
