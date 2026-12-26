import type { ZodType, z } from 'zod';
import type { Game, LiveEvent, Match, Person, Presence, Team } from './types.ts';

export type * from './types.ts';

/** Who triggered an action. `person` is null for an admin without a linked profile. */
export interface Caller {
  admin: boolean;
  person: Person | null;
}

export interface ActionOptions<T> {
  /** `guest` needs a linked profile, `admin` needs the admin login. */
  role: 'guest' | 'admin';
  /** Every input is validated before the handler runs. */
  input: ZodType<T>;
}

/** Handed to the default export of an extension's `server.ts`. */
export interface ExtensionContext {
  id: string;
  /** Zod, to describe the input of actions. Passed in, so extensions need no packages of their own. */
  z: typeof z;
  log(message: string): void;

  /** Current values of the settings declared in extension.json. */
  setting<T extends number | boolean | string>(key: string): T;

  /** Persistent key-value storage. Values must be JSON. */
  storage: {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): void;
    delete(key: string): void;
  };

  /** Read-only view of the event. */
  teams(): Team[];
  people(): Person[];
  games(): Game[];
  matches(): Match[];
  presence(): Record<string, Presence>;

  /**
   * Live state for the pages. `public` goes to everyone, `admin` only to the admin and `personal`
   * only to one person. Never put secrets such as quiz answers into `public`.
   */
  publish(state: unknown): void;
  publishAdmin(state: unknown): void;
  publishTo(personId: number, state: unknown): void;
  /** Forget all personal states, for example when a new round starts. */
  clearPersonal(): void;

  /** Register something the pages can call with `act(name, input)`. The result is sent back. */
  action<T>(name: string, options: ActionOptions<T>, handler: (input: T, caller: Caller) => unknown): void;

  /** Runs after any change to people, teams or matches. */
  onChange(handler: () => void): void;
  onEvent(handler: (event: LiveEvent) => void): void;

  /** Timers that are cleaned up when the extension is switched off. */
  setTimeout(handler: () => void, ms: number): () => void;
  setInterval(handler: () => void, ms: number): () => void;

  /** Short call to action on every phone. Pass null to remove it. */
  callout(text: string | null): void;
  /** Ask the projector to stay on this extension's scene until released. The admin can override it. */
  focusScreen(): void;
  releaseScreen(): void;
  /** Big message with confetti on the projector. */
  celebrate(text: string, color?: string): void;

  /** Enter the result of a versus match. Points follow the normal scoring rules. */
  finishMatch(matchId: number, scores: Record<string, number>): void;
  /** Give or take team points outside a match. Shows up in the score history with the reason. */
  adjustPoints(teamId: number, points: number, reason: string): void;
}

/** Return a function to clean up anything the context does not handle. */
// biome-ignore lint/suspicious/noConfusingVoidType: returning nothing is allowed
export type ExtensionSetup = (ctx: ExtensionContext) => void | (() => void);
