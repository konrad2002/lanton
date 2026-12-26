/** Types shared by server, web app and extensions. All timestamps are epoch milliseconds. */

export type Id = number;

export interface Team {
  id: Id;
  name: string;
  /** Hex colour, e.g. #e4572e */
  color: string;
}

export interface Person {
  id: Id;
  name: string;
  nickname: string | null;
  teamId: Id | null;
  photo: string | null;
  steamId: string | null;
  /** Local dates (YYYY-MM-DD) on which this person attends. Empty means the whole event. */
  days: string[];
}

export type GameKind = 'pc' | 'console' | 'irl' | 'quiz';

export interface Game {
  id: Id;
  name: string;
  kind: GameKind;
  icon: string;
  steamAppId: number | null;
  rules: string;
}

export type MatchState = 'idea' | 'planned' | 'lineup' | 'live' | 'done' | 'cancelled';

export interface Match {
  id: Id;
  title: string;
  gameId: Id | null;
  /** Players per team. 0 means the whole team plays. */
  teamSize: number;
  state: MatchState;
  scheduledAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  location: string;
  /** Points the winner gets. */
  points: number;
  bestOf: number;
  note: string;
  /** Match score per team id, e.g. rounds won. */
  scores: Record<string, number>;
  /** null while open or when the match ended in a draw. */
  winnerTeamId: Id | null;
  /** Points actually awarded per team id. Empty until the match is done. */
  awarded: Record<string, number>;
  mvpId: Id | null;
  players: { personId: Id; teamId: Id }[];
}

export interface Adjustment {
  id: Id;
  teamId: Id;
  points: number;
  reason: string;
  at: number;
}

export interface ScheduleItem {
  id: Id;
  title: string;
  at: number;
  minutes: number | null;
  location: string;
  icon: string;
}

export interface Announcement {
  id: Id;
  text: string;
  /** Optional countdown target. */
  countdownTo: number | null;
  active: boolean;
  at: number;
}

export type PresenceStatus = 'online' | 'idle' | 'offline';
export type PresenceVia = 'page' | 'network' | 'steam' | 'manual';

export interface Presence {
  status: PresenceStatus;
  via: PresenceVia[];
  since: number | null;
}

export interface PlaySession {
  id: Id;
  personId: Id;
  name: string;
  appId: number | null;
  source: 'steam' | 'manual';
  startedAt: number;
  /** null while still running */
  endedAt: number | null;
}

export interface NowPlaying {
  personId: Id;
  name: string;
  appId: number | null;
  source: 'steam' | 'manual';
  since: number;
  /** Set when this is part of a versus match, so it is not counted as playing for fun. */
  matchId: Id | null;
}

export interface SceneConfig {
  id: string;
  enabled: boolean;
  seconds: number;
}

export interface Settings {
  eventName: string;
  tagline: string;
  location: string;
  startsAt: number | null;
  endsAt: number | null;
  /** Address printed on the projector QR code. Empty means: use the address of the screen itself. */
  joinUrl: string;
  guestCanCreate: boolean;
  guestCanPickTeam: boolean;
  guestCanEditOwn: boolean;
  defaultPoints: number;
  drawRule: 'split' | 'none' | 'full';
  mvpVoting: boolean;
  networkScan: boolean;
  steamPolling: boolean;
  scenes: SceneConfig[];
}

export interface ScoreEntry {
  at: number;
  label: string;
  matchId: Id | null;
  delta: Record<string, number>;
  totals: Record<string, number>;
}

export interface Score {
  totals: Record<string, number>;
  wins: Record<string, number>;
  history: ScoreEntry[];
  /** Points in matches that have not been played yet. */
  open: number;
}

export interface ScreenState {
  /** Scene fixed by the admin. */
  pinned: string | null;
  /** Scene requested by an extension, used unless the admin pinned one. */
  focus: { scene: string; by: string } | null;
  /** Address of this server in the local network, for the join QR code. */
  lanUrl: string | null;
}

export interface GameStat {
  key: string;
  name: string;
  appId: number | null;
  funMs: number;
  versusMs: number;
  players: number;
  sessions: number;
}

export interface PersonStat {
  personId: Id;
  funMs: number;
  versusMs: number;
  games: number;
  topGame: string | null;
  longestMs: number;
  longestGame: string | null;
  matches: number;
  wins: number;
  draws: number;
  mvps: number;
  pointsWon: number;
}

export interface Stats {
  totalFunMs: number;
  totalVersusMs: number;
  games: GameStat[];
  people: PersonStat[];
  /** People who spent the most time in the same game at the same time. */
  duos: { a: Id; b: Id; ms: number; game: string }[];
  /** Play time per clock hour of the event, oldest first. */
  hours: { at: number; ms: number }[];
  peak: { at: number; players: number } | null;
}

export interface EarnedAchievement {
  personId: Id;
  key: string;
  at: number;
}

export interface AchievementDef {
  key: string;
  icon: string;
  title: string;
  text: string;
}

export interface ExtensionSetting {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'text' | 'select';
  default: number | boolean | string;
  options?: { value: string; label: string }[];
}

export interface ExtensionInfo {
  id: string;
  name: string;
  description: string;
  version: string;
  icon: string;
  enabled: boolean;
  error: string | null;
  pages: { guest: boolean; screen: boolean; admin: boolean };
  settings: ExtensionSetting[];
  values: Record<string, number | boolean | string>;
  /** Cache key of the web bundle, null when there is none. */
  bundle: string | null;
  /** A short call to action shown on every phone, e.g. "Quiz läuft, mach mit!" */
  callout: string | null;
}

export interface DeviceInfo {
  id: Id;
  personId: Id;
  label: string;
  mac: string | null;
  ip: string | null;
  lastSeen: number;
  online: boolean;
}

export interface Me {
  personId: Id;
  /** Enter this code on another device to use the same profile there. */
  linkCode: string;
  /** Matches with an open MVP vote for this person, and the current choice. */
  mvpVotes: Record<string, Id>;
}

export interface AdminState {
  devices: DeviceInfo[];
  linkCodes: Record<string, string>;
  presenceOverride: Record<string, 'here' | 'gone'>;
  unknownDevices: { ip: string; mac: string }[];
  steam: {
    keyPresent: boolean;
    lastOk: number | null;
    error: string | null;
    /** People whose Steam profile hides what they play. */
    hidden: Id[];
  };
  backup: { lastAt: number | null; count: number };
  clients: number;
  audit: { at: number; who: string; action: string; detail: string }[];
}

/** Everything the server pushes. Each key is sent separately and only when it changed. */
export interface Slices {
  settings: Settings;
  teams: Team[];
  people: Person[];
  games: Game[];
  matches: Match[];
  adjustments: Adjustment[];
  schedule: ScheduleItem[];
  announcements: Announcement[];
  presence: Record<string, Presence>;
  playing: NowPlaying[];
  score: Score;
  stats: Stats;
  achievements: EarnedAchievement[];
  screen: ScreenState;
  extensions: ExtensionInfo[];
  mvp: Record<string, Record<string, number>>;
  admin: AdminState | null;
  me: Me | null;
}

export type LiveEvent =
  | { name: 'match-finished'; matchId: Id }
  | { name: 'achievement'; personId: Id; key: string }
  | { name: 'announcement'; text: string }
  | { name: 'screen-next' }
  | { name: 'celebrate'; text: string; color?: string }
  | { name: 'reload' };

export type ServerMessage =
  | { t: 'hello'; now: number; admin: boolean; version: string }
  | { t: 'slice'; name: string; data: unknown }
  | { t: 'event'; event: LiveEvent };

export const ACHIEVEMENTS: AchievementDef[] = [
  { key: 'first-blood', icon: '🩸', title: 'Erstes Blut', text: 'Hat das erste Versus-Match gewonnen' },
  { key: 'streak-3', icon: '🔥', title: 'Lauf', text: 'Drei Versus-Matches in Folge gewonnen' },
  { key: 'mvp', icon: '⭐', title: 'MVP', text: 'Wurde zum wertvollsten Spieler gewählt' },
  {
    key: 'all-rounder',
    icon: '🧩',
    title: 'Allrounder',
    text: 'Versus in drei verschiedenen Spielen gespielt',
  },
  { key: 'offline-hero', icon: '🎯', title: 'Echtes Leben', text: 'Ein Versus-Match ohne Computer gewonnen' },
  { key: 'workhorse', icon: '🐴', title: 'Arbeitstier', text: 'Fünf Versus-Matches gespielt' },
  { key: 'night-owl', icon: '🦉', title: 'Nachteule', text: 'Zwischen 3 und 5 Uhr noch gespielt' },
  { key: 'early-bird', icon: '🐓', title: 'Frühaufsteher', text: 'Zwischen 6 und 8 Uhr schon angefangen' },
  { key: 'marathon', icon: '🏃', title: 'Marathon', text: 'Drei Stunden am Stück dasselbe Spiel' },
  { key: 'explorer', icon: '🧭', title: 'Entdecker', text: 'Fünf verschiedene Spiele gespielt' },
  { key: 'party', icon: '🎉', title: 'Volle Lobby', text: 'Mit vier anderen gleichzeitig im selben Spiel' },
  { key: 'ten-hours', icon: '⏱️', title: 'Zweistellig', text: 'Zehn Stunden Spielzeit gesammelt' },
];
