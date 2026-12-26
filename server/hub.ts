import type { WebSocket } from 'ws';
import type { LiveEvent, ServerMessage } from '../shared/types.ts';

export interface Client {
  ws: WebSocket;
  admin: boolean;
  personId: number | null;
  deviceId: number | null;
  ip: string;
  /** False while the page is in the background. */
  visible: boolean;
  alive: boolean;
  sent: Map<string, string>;
}

type Audience = 'all' | 'admin' | 'person';
interface Slice {
  audience: Audience;
  compute: (personId: number) => unknown;
}

/** Keeps every connected page up to date. A slice is only sent to a client when its content changed. */
export class Hub {
  readonly clients = new Set<Client>();
  private slices = new Map<string, Slice>();
  private timer: NodeJS.Timeout | null = null;
  private closed = false;
  private listeners = new Set<() => void>();
  readonly eventListeners = new Set<(e: LiveEvent) => void>();

  define(name: string, compute: (personId: number) => unknown, audience: Audience = 'all'): void {
    this.slices.set(name, { audience, compute });
  }

  remove(name: string): void {
    this.slices.delete(name);
    for (const c of this.clients) if (c.sent.delete(name)) this.send(c, { t: 'slice', name, data: null });
  }

  onFlush(fn: () => void): void {
    this.listeners.add(fn);
  }

  /** Call after any change. Several changes in a row are combined. */
  touch(): void {
    if (this.closed) return;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      for (const l of this.listeners) l();
      this.flush();
    }, 25);
  }

  private flush(only?: Client): void {
    const targets = only ? [only] : [...this.clients];
    if (targets.length === 0) return;
    for (const [name, slice] of this.slices) {
      let shared: string | undefined;
      const perPerson = new Map<number, string>();
      for (const c of targets) {
        let text: string;
        if (slice.audience === 'person') {
          if (c.personId === null) text = 'null';
          else {
            text = perPerson.get(c.personId) ?? encode(slice.compute(c.personId));
            perPerson.set(c.personId, text);
          }
        } else if (slice.audience === 'admin' && !c.admin) text = 'null';
        else {
          shared ??= encode(slice.compute(0));
          text = shared;
        }
        if (c.sent.get(name) === text) continue;
        if (text === 'null' && !c.sent.has(name)) continue;
        c.sent.set(name, text);
        if (c.ws.readyState === c.ws.OPEN) {
          c.ws.send(`{"t":"slice","name":${JSON.stringify(name)},"data":${text}}`);
        }
      }
    }
  }

  add(client: Client, version: string): void {
    this.clients.add(client);
    this.send(client, { t: 'hello', now: Date.now(), admin: client.admin, version });
    this.flush(client);
  }

  send(client: Client, msg: ServerMessage): void {
    if (client.ws.readyState === client.ws.OPEN) client.ws.send(JSON.stringify(msg));
  }

  emit(event: LiveEvent): void {
    for (const c of this.clients) this.send(c, { t: 'event', event });
    for (const l of this.eventListeners) l(event);
  }

  /** Drops connections that stopped answering, e.g. a laptop that was closed. */
  heartbeat(): void {
    for (const c of this.clients) {
      if (!c.alive) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      c.ws.ping();
    }
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.clients) c.ws.terminate();
    this.clients.clear();
  }
}

const encode = (v: unknown) => JSON.stringify(v ?? null);
