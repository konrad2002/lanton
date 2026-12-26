import { useEffect, useRef, useState } from 'react';
import { ACHIEVEMENTS, type LiveEvent } from '../../../shared/types.ts';
import { displayName } from '../../../shared/util.ts';
import { points, relative, time } from '../format.ts';
import { onLiveEvent, useConnection, useSlice } from '../live.ts';
import { useAgenda } from '../match.tsx';
import { Avatar, AvatarRow, Countdown, cx, sideOf, teamVars, useNow } from '../ui.tsx';
import { confetti, enableSound, play } from './effects.ts';
import { Scene, useHasContent } from './scenes.tsx';

type Overlay = Extract<LiveEvent, { name: 'match-finished' | 'achievement' | 'announcement' | 'celebrate' }>;
const OVERLAY_MS = { 'match-finished': 11_000, achievement: 6000, announcement: 9000, celebrate: 8000 };

/** Order: pinned by the admin, wanted by an extension, a lineup being introduced, else the rotation. */
function useScene(): string {
  const { pinned, focus } = useSlice('screen');
  const { scenes } = useSlice('settings');
  const matches = useSlice('matches');
  const hasContent = useHasContent();
  const [index, setIndex] = useState(0);

  const live = matches.filter((m) => m.state === 'live').map((m) => ({ id: `match:${m.id}`, seconds: 20 }));
  const normal = scenes.filter((s) => s.enabled && hasContent(s.id));
  // While a match is running, it comes back after every other scene.
  const rotation = live.length > 0 ? normal.flatMap((s, i) => [live[i % live.length]!, s]) : normal;
  const list = rotation.length > 0 ? rotation : [...live, { id: 'score', seconds: 20 }];
  const current = list[index % list.length]!;
  const { seconds } = current;

  useEffect(() => {
    const t = setTimeout(() => setIndex((i) => i + 1), seconds * 1000);
    return () => clearTimeout(t);
  }, [index, seconds]);
  useEffect(() => onLiveEvent((e) => e.name === 'screen-next' && setIndex((i) => i + 1)), []);

  if (pinned && hasContent(pinned)) return pinned;
  if (focus && hasContent(focus.scene)) return focus.scene;
  const lineup = matches.find((m) => m.state === 'lineup');
  return lineup ? `match:${lineup.id}` : current.id;
}

function OverlayView({ event }: { event: Overlay }) {
  const matches = useSlice('matches');
  const teams = useSlice('teams');
  const people = useSlice('people');
  if (event.name === 'match-finished') {
    const m = matches.find((x) => x.id === event.matchId);
    if (!m) return null;
    const winner = teams.find((t) => t.id === m.winnerTeamId);
    return (
      <div className="overlay win" style={teamVars(winner)}>
        <p>{m.title}</p>
        <h1>{winner ? `${winner.name} gewinnt` : 'Unentschieden'}</h1>
        <b className="num">{teams.map((t) => points(m.scores[t.id] ?? 0)).join(' : ')}</b>
        {winner && <AvatarRow ids={sideOf(m, winner.id)} size="calc(var(--u) * 9)" max={8} />}
        <p>
          {winner
            ? `+${points(m.awarded[winner.id] ?? 0)} Punkte`
            : `${points(Object.values(m.awarded)[0] ?? 0)} Punkte für jedes Team`}
        </p>
      </div>
    );
  }
  if (event.name === 'achievement') {
    const a = ACHIEVEMENTS.find((x) => x.key === event.key);
    const p = people.find((x) => x.id === event.personId);
    if (!a || !p) return null;
    return (
      <div className="overlay badge">
        <Avatar person={p} size="calc(var(--u) * 8)" />
        <div>
          <p>{displayName(p)}</p>
          <h1>
            {a.icon} {a.title}
          </h1>
          <p>{a.text}</p>
        </div>
      </div>
    );
  }
  return (
    <div
      className="overlay notice"
      style={event.name === 'celebrate' && event.color ? { background: event.color } : undefined}
    >
      <h1>{event.text}</h1>
    </div>
  );
}

export default function Screen() {
  const scene = useScene();
  const [queue, setQueue] = useState<Overlay[]>([]);
  const [sound, setSound] = useState(false);
  const [idle, setIdle] = useState(false);
  const teams = useSlice('teams');
  const matches = useSlice('matches');
  const score = useSlice('score');
  const { eventName } = useSlice('settings');
  const notice = useSlice('announcements').find((a) => a.active);
  const { status } = useConnection();
  const agenda = useAgenda();
  const now = useNow();
  const current = queue[0];
  const state = useRef({ teams, matches });
  state.current = { teams, matches };

  useEffect(
    () =>
      onLiveEvent((e) => {
        if (e.name === 'reload') location.reload();
        if (
          e.name === 'match-finished' ||
          e.name === 'achievement' ||
          e.name === 'announcement' ||
          e.name === 'celebrate'
        )
          // The result comes first, achievements from the same match can wait.
          setQueue((q) => (e.name === 'match-finished' ? [e, ...q] : [...q, e]).slice(0, 8));
      }),
    [],
  );
  useEffect(() => {
    if (!current) return;
    let stop = () => {};
    if (current.name === 'match-finished' || current.name === 'celebrate') {
      play('fanfare');
      const m =
        current.name === 'match-finished' && state.current.matches.find((x) => x.id === current.matchId);
      const winner = m && state.current.teams.find((t) => t.id === m.winnerTeamId);
      stop = confetti([
        ...(winner ? [winner.color] : state.current.teams.map((t) => t.color)),
        '#ffffff',
        '#f3d98b',
      ]);
    } else play('notice');
    const t = setTimeout(() => setQueue((q) => q.slice(1)), OVERLAY_MS[current.name]);
    return () => {
      clearTimeout(t);
      stop();
    };
  }, [current]);

  // Hide the pointer and the buttons when nobody moves the mouse.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = setTimeout(() => setIdle(true), 3000);
    };
    wake();
    addEventListener('pointermove', wake);
    return () => {
      clearTimeout(t);
      removeEventListener('pointermove', wake);
    };
  }, []);

  const next = agenda[0];
  const showNotice = notice && (!notice.countdownTo || notice.countdownTo > now - 60_000);
  return (
    <div className={cx('screen', idle && 'idle')}>
      <div className="stage" key={scene}>
        <Scene id={scene} />
      </div>
      {showNotice && (
        <div className="ticker">
          <span>{notice.text}</span>
          {notice.countdownTo && <Countdown to={notice.countdownTo} />}
        </div>
      )}
      <footer>
        <b>{eventName}</b>
        <span className="mini-score">
          {teams.map((t) => (
            <span key={t.id} style={teamVars(t)}>
              {points(score.totals[t.id] ?? 0)}
            </span>
          ))}
        </span>
        <span className="next">
          {next && `${next.match ? next.match.title : next.item.title} ${relative(next.at, now)}`}
        </span>
        <time>{time(now)}</time>
      </footer>
      {current && <OverlayView key={JSON.stringify(current)} event={current} />}
      {status === 'lost' && <div className="lost">Verbindung unterbrochen …</div>}
      <div className="controls">
        {!sound && (
          <button type="button" className="btn" onClick={() => void enableSound().then(() => setSound(true))}>
            🔊 Ton an
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() =>
            document.fullscreenElement
              ? void document.exitFullscreen()
              : void document.documentElement.requestFullscreen()
          }
        >
          Vollbild
        </button>
      </div>
    </div>
  );
}
