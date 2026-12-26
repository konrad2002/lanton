import {
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { Link } from 'wouter';
import type { Id, Match, Person, PresenceStatus, Team } from '../../shared/types.ts';
import { displayName } from '../../shared/util.ts';
import { clock, inkOn, points } from './format.ts';
import { serverNow, useSlice } from './live.ts';

export const teamVars = (team: Team | undefined): CSSProperties =>
  ({ '--team': team?.color ?? '#6b7078', '--team-ink': inkOn(team?.color ?? '#6b7078') }) as CSSProperties;

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');

/** Re-renders in a fixed rhythm and returns the server time. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const t = setInterval(() => setNow(serverNow()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

export function usePerson(id: Id | null | undefined): Person | undefined {
  return useSlice('people').find((p) => p.id === id);
}
export function useTeam(id: Id | null | undefined): Team | undefined {
  return useSlice('teams').find((t) => t.id === id);
}
export function useGame(id: Id | null | undefined) {
  return useSlice('games').find((g) => g.id === id);
}
/** The person using this device, if linked. */
export function useMyself(): Person | undefined {
  return usePerson(useSlice('me')?.personId);
}

// --- toasts

let toasts: { id: number; text: string; kind: 'info' | 'error' }[] = [];
let toastId = 0;
const toastListeners = new Set<() => void>();
export function toast(text: string, kind: 'info' | 'error' = 'info', ms = 5000): void {
  const id = ++toastId;
  const update = (next: typeof toasts) => {
    toasts = next;
    for (const l of toastListeners) l();
  };
  update([...toasts.slice(-3), { id, text, kind }]);
  setTimeout(() => update(toasts.filter((t) => t.id !== id)), ms);
}
export function Toasts() {
  const list = useSyncExternalStore(
    (l) => {
      toastListeners.add(l);
      return () => toastListeners.delete(l);
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={cx('toast', t.kind)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** Runs something that talks to the server: blocks double clicks and shows errors. */
export function useRun(): [boolean, (fn: () => Promise<unknown>, done?: string) => Promise<boolean>] {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message, 'error', 7000);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, run];
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> & {
  kind?: 'primary' | 'plain' | 'danger' | 'quiet';
  small?: boolean;
  /** Asks before running. */
  confirm?: string;
  /** Message after success. */
  done?: string;
  onClick?: () => unknown;
};
export function Button({ kind = 'plain', small, confirm, done, onClick, className, ...rest }: ButtonProps) {
  const [busy, run] = useRun();
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={cx('btn', kind, small && 'small', className)}
      onClick={
        onClick &&
        (() => {
          if (confirm && !window.confirm(confirm)) return;
          void run(async () => onClick(), done);
        })
      }
    />
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is passed in as children
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Check({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current.close()}
    >
      <div>
        <header>
          <h2>{title}</h2>
          <button
            type="button"
            className="btn quiet"
            aria-label="Schließen"
            onClick={() => ref.current?.close()}
          >
            ✕
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      <header>
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;

// --- people

export const PRESENCE_LABEL: Record<PresenceStatus, string> = {
  online: 'aktiv',
  idle: 'im Haus',
  offline: 'nicht da',
};

export function Avatar({
  person,
  size = 40,
  presence = false,
}: {
  person: Person | undefined;
  /** Number of pixels, or any CSS length. */
  size?: number | string;
  presence?: boolean;
}) {
  const team = useTeam(person?.teamId);
  const status = useSlice('presence')[person?.id ?? 0]?.status ?? 'offline';
  const name = person ? displayName(person) : '?';
  const initials = name
    .split(/[\s_-]+/)
    .map((w) => [...w][0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span
      className={cx('avatar', presence && status)}
      style={{ ...teamVars(team), '--size': typeof size === 'number' ? `${size}px` : size } as CSSProperties}
      title={presence ? `${name}, ${PRESENCE_LABEL[status]}` : name}
    >
      {person?.photo ? <img src={person.photo} alt="" loading="lazy" /> : <span>{initials}</span>}
      {presence && <i />}
    </span>
  );
}

export function PersonLine({ person, children }: { person: Person; children?: ReactNode }) {
  return (
    <Link href={`/person/${person.id}`} className="person-line">
      <Avatar person={person} presence />
      <span>
        <b>{displayName(person)}</b>
        {children && <small>{children}</small>}
      </span>
    </Link>
  );
}

export function AvatarRow({ ids, size = 32, max = 8 }: { ids: Id[]; size?: number | string; max?: number }) {
  const people = useSlice('people');
  return (
    <span className="avatar-row">
      {ids.slice(0, max).map((id) => (
        <Avatar key={id} person={people.find((p) => p.id === id)} size={size} />
      ))}
      {ids.length > max && <em>+{ids.length - max}</em>}
    </span>
  );
}

// --- games and score

/** Steam header image, or the icon when there is none. */
export function GameArt({ appId, icon = '🎮', name }: { appId: number | null; icon?: string; name: string }) {
  const [failed, setFailed] = useState<number | null>(null);
  return appId && failed !== appId ? (
    <img
      className="art"
      src={`/steam/${appId}.jpg`}
      alt={name}
      loading="lazy"
      onError={() => setFailed(appId)}
    />
  ) : (
    <span className="art" role="img" aria-label={name}>
      {icon}
    </span>
  );
}

/** Both teams pull on one bar. The slanted edge sits where the points put it. */
export function Tug() {
  const teams = useSlice('teams');
  const { totals } = useSlice('score');
  const values = teams.map((t) => Math.max(0, totals[t.id] ?? 0));
  const sum = values.reduce((a, b) => a + b, 0);
  return (
    <div className="tug" aria-hidden="true">
      {teams.map((t, i) => (
        <i
          key={t.id}
          style={{ ...teamVars(t), flexGrow: sum === 0 ? 1 : Math.max(0.06, values[i]! / sum) }}
        />
      ))}
    </div>
  );
}

export function ScoreBoard() {
  const teams = useSlice('teams');
  const score = useSlice('score');
  return (
    <div className="scoreboard">
      <div className="sides">
        {teams.map((t) => (
          <div key={t.id} style={teamVars(t)}>
            <span>{t.name}</span>
            <b>{points(score.totals[t.id] ?? 0)}</b>
          </div>
        ))}
      </div>
      <Tug />
      {score.open > 0 && <p>Noch {points(score.open)} Punkte zu holen</p>}
    </div>
  );
}

export const sideOf = (m: Match, teamId: Id) =>
  m.players.filter((p) => p.teamId === teamId).map((p) => p.personId);

export const STATE_LABEL: Record<Match['state'], string> = {
  idea: 'Idee',
  planned: 'Geplant',
  lineup: 'Aufstellung',
  live: 'Läuft',
  done: 'Beendet',
  cancelled: 'Abgesagt',
};

export function Countdown({ to }: { to: number }) {
  const now = useNow();
  return <span className="num">{to > now ? clock(to - now) : 'jetzt'}</span>;
}
