import { useSyncExternalStore } from 'react';
import type { LiveEvent, ServerMessage, Slices } from '../../shared/types.ts';

/** Client side of the live connection. The server pushes slices, components subscribe to them by name. */
const EMPTY: Slices = {
  settings: {
    eventName: 'LAN-Party',
    tagline: '',
    location: '',
    startsAt: null,
    endsAt: null,
    joinUrl: '',
    guestCanCreate: true,
    guestCanPickTeam: true,
    guestCanEditOwn: false,
    defaultPoints: 3,
    drawRule: 'split',
    mvpVoting: true,
    networkScan: true,
    steamPolling: true,
    scenes: [],
  },
  teams: [],
  people: [],
  games: [],
  matches: [],
  adjustments: [],
  schedule: [],
  announcements: [],
  presence: {},
  playing: [],
  score: { totals: {}, wins: {}, history: [], open: 0 },
  stats: { totalFunMs: 0, totalVersusMs: 0, games: [], people: [], duos: [], hours: [], peak: null },
  achievements: [],
  screen: { pinned: null, focus: null, lanUrl: null },
  extensions: [],
  mvp: {},
  admin: null,
  me: null,
};

interface Connection {
  status: 'connecting' | 'open' | 'lost';
  /** True once the first full state has arrived. */
  ready: boolean;
  admin: boolean;
}

const slices = new Map<string, unknown>(Object.entries(EMPTY));
let connection: Connection = { status: 'connecting', ready: false, admin: false };
let version: string | null = null;
let offset = 0;
let socket: WebSocket | null = null;
let retry = 500;
let retryTimer: number | undefined;

const listeners = new Set<() => void>();
const eventListeners = new Set<(e: LiveEvent) => void>();
const notify = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const setConnection = (patch: Partial<Connection>) => {
  connection = { ...connection, ...patch };
  notify();
};

/** Server time, so countdowns are right on devices with a wrong clock. */
export const serverNow = () => Date.now() + offset;

export function connect(): void {
  window.clearTimeout(retryTimer);
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/live`);
  socket = ws;
  ws.onmessage = (m) => {
    if (socket !== ws) return;
    const msg = JSON.parse(m.data) as ServerMessage;
    if (msg.t === 'hello') {
      offset = msg.now - Date.now();
      retry = 500;
      // After an update the old page would not fit the new server any more.
      if (version && version !== msg.version) location.reload();
      version = msg.version;
      // Private slices of a previous login must not linger. The server sends what still applies.
      slices.set('admin', null);
      slices.set('me', null);
      setConnection({ status: 'open', admin: msg.admin });
      ws.send(document.hidden ? 'hidden' : 'visible');
    } else if (msg.t === 'slice') {
      slices.set(msg.name, msg.data);
      if (msg.name === 'mvp') connection = { ...connection, ready: true };
      notify();
    } else for (const l of eventListeners) l(msg.event);
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    setConnection({ status: 'lost' });
    retryTimer = window.setTimeout(connect, retry);
    retry = Math.min(retry * 1.7, 5000);
  };
}

/** Needed after a login, because the server decides at connect time what a client may see. */
export function reconnect(): void {
  const old = socket;
  socket = null;
  old?.close();
  connect();
}

document.addEventListener('visibilitychange', () => {
  if (socket?.readyState === WebSocket.OPEN) socket.send(document.hidden ? 'hidden' : 'visible');
  else if (!document.hidden) reconnect();
});

export function useSlice<K extends keyof Slices>(name: K): Slices[K] {
  return useSyncExternalStore(subscribe, () => slices.get(name) as Slices[K]);
}

/** State an extension published. null until something was published. */
export function useRawSlice<T>(name: string): T | null {
  return useSyncExternalStore(subscribe, () => (slices.get(name) as T | undefined) ?? null);
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, () => connection);
}

export function onLiveEvent(fn: (e: LiveEvent) => void): () => void {
  eventListeners.add(fn);
  return () => {
    eventListeners.delete(fn);
  };
}

async function post<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    throw new Error('Keine Verbindung zum Server');
  }
  const data = await res.json().catch(() => ({ error: `Fehler ${res.status}` }));
  if (!res.ok) throw new Error(data.error ?? `Fehler ${res.status}`);
  return data as T;
}

export const act = <T = unknown>(name: string, input?: unknown) => post<T>(`/api/do/${name}`, input);
export const actExtension = <T = unknown>(id: string, name: string, input?: unknown) =>
  post<T>(`/api/ext/${id}/${name}`, input);
