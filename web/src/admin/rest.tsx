import { useState } from 'react';
import { Link } from 'wouter';
import type { Game, SceneConfig, ScheduleItem, Settings, Team } from '../../../shared/types.ts';
import { ExtensionView } from '../extension.tsx';
import { dayTime, fromInput, points, relative, toInput } from '../format.ts';
import { act, reconnect, serverNow, useSlice } from '../live.ts';
import { QrCode, SCENE_NAMES, useJoinUrl } from '../screen/scenes.tsx';
import { Button, Check, cx, Empty, Field, Modal, ScoreBoard, Section, teamVars, useNow } from '../ui.tsx';

// --- teams and points

export function TeamsAdmin() {
  const teams = useSlice('teams');
  const adjustments = useSlice('adjustments');
  const [team, setTeam] = useState<number | null>(null);
  const [value, setValue] = useState('1');
  const [reason, setReason] = useState('');
  return (
    <>
      <h1>Teams & Punkte</h1>
      <ScoreBoard />
      <Section title="Teams">
        {teams.map((t) => (
          <TeamForm key={t.id} team={t} />
        ))}
        <TeamForm key={`new${teams.length}`} />
      </Section>
      <Section title="Extrapunkte vergeben">
        <p>Für alles neben den Matches. Mit Minus davor wird abgezogen.</p>
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <div className="choices">
            {teams.map((t) => (
              <button
                key={t.id}
                type="button"
                className={cx('choice', team === t.id && 'on')}
                aria-pressed={team === t.id}
                style={teamVars(t)}
                onClick={() => setTeam(t.id)}
              >
                {t.name}
              </button>
            ))}
          </div>
          <div className="pair">
            <Field label="Punkte">
              <input value={value} onChange={(e) => setValue(e.target.value)} />
            </Field>
            <Field label="Wofür?">
              <input value={reason} maxLength={100} onChange={(e) => setReason(e.target.value)} />
            </Field>
          </div>
          <Button
            kind="primary"
            type="submit"
            disabled={!team || !reason.trim() || !Number(value.replace(',', '.'))}
            onClick={async () => {
              await act('points.add', { teamId: team, points: Number(value.replace(',', '.')), reason });
              setReason('');
            }}
          >
            Eintragen
          </Button>
        </form>
        <ul className="list">
          {adjustments.map((a) => (
            <li key={a.id}>
              <b className="num">
                {a.points > 0 && '+'}
                {points(a.points)}
              </b>{' '}
              {teams.find((t) => t.id === a.teamId)?.name}: {a.reason}
              <Button small kind="quiet" onClick={() => act('points.delete', { id: a.id })}>
                Entfernen
              </Button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function TeamForm({ team }: { team?: Team }) {
  const [name, setName] = useState(team?.name ?? '');
  const [color, setColor] = useState(team?.color ?? '#2f9e6e');
  const changed = !team || name !== team.name || color !== team.color;
  return (
    <form className="inline" onSubmit={(e) => e.preventDefault()}>
      <input type="color" aria-label="Teamfarbe" value={color} onChange={(e) => setColor(e.target.value)} />
      <input
        value={name}
        maxLength={30}
        aria-label="Teamname"
        placeholder="Weiteres Team"
        onChange={(e) => setName(e.target.value)}
      />
      <Button
        type="submit"
        disabled={!changed || !name.trim()}
        onClick={() => act('team.save', { ...(team && { id: team.id }), name, color })}
      >
        {team ? 'Speichern' : 'Anlegen'}
      </Button>
      {team && (
        <Button
          kind="quiet"
          confirm={`${team.name} löschen? Die Leute bleiben, sind aber ohne Team.`}
          onClick={() => act('team.delete', { id: team.id })}
        >
          Löschen
        </Button>
      )}
    </form>
  );
}

// --- programme and announcements

export function ProgramAdmin() {
  const schedule = useSlice('schedule');
  const announcements = useSlice('announcements');
  const [edit, setEdit] = useState<ScheduleItem | 'new' | null>(null);
  const [text, setText] = useState('');
  const [minutes, setMinutes] = useState('');
  return (
    <>
      <h1>Programm & Ansagen</h1>
      <Section title="Ansage machen">
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <Field label="Text" hint="Erscheint sofort auf dem Beamer und auf allen offenen Handys.">
            <input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="Countdown in Minuten (optional)">
            <input value={minutes} inputMode="numeric" onChange={(e) => setMinutes(e.target.value)} />
          </Field>
          <Button
            kind="primary"
            type="submit"
            disabled={!text.trim() || (minutes !== '' && !(Number(minutes) > 0))}
            onClick={async () => {
              await act('announcement.save', {
                text,
                countdownTo: minutes ? Math.round(serverNow() + Number(minutes) * 60_000) : null,
              });
              setText('');
              setMinutes('');
            }}
          >
            Durchsagen
          </Button>
        </form>
        <ul className="list">
          {announcements.map((a) => (
            <li key={a.id} className={cx(!a.active && 'off')}>
              {a.text}
              <Button
                small
                onClick={() =>
                  act('announcement.save', {
                    id: a.id,
                    text: a.text,
                    countdownTo: a.countdownTo,
                    active: !a.active,
                  })
                }
              >
                {a.active ? 'Ausblenden' : 'Wieder zeigen'}
              </Button>
              <Button small kind="quiet" onClick={() => act('announcement.delete', { id: a.id })}>
                Löschen
              </Button>
            </li>
          ))}
        </ul>
      </Section>
      <Section
        title="Programmpunkte"
        aside={
          <Button small onClick={() => setEdit('new')}>
            Neuer Punkt
          </Button>
        }
      >
        <p>Essen, Aufbau, Spaziergang. Matches mit Uhrzeit erscheinen von allein im Programm.</p>
        <ul className="list">
          {schedule.map((s) => (
            <li key={s.id}>
              <b className="num">{dayTime(s.at)}</b> {s.icon} {s.title}
              <Button small onClick={() => setEdit(s)}>
                Bearbeiten
              </Button>
            </li>
          ))}
        </ul>
        {schedule.length === 0 && <Empty>Noch keine Programmpunkte.</Empty>}
      </Section>
      {edit && <ScheduleForm item={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ScheduleForm({ item, onClose }: { item: ScheduleItem | undefined; onClose: () => void }) {
  const [form, setForm] = useState({
    title: item?.title ?? '',
    icon: item?.icon ?? '',
    at: item?.at ?? null,
    location: item?.location ?? '',
    minutes: item?.minutes ? String(item.minutes) : '',
  });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  return (
    <Modal title="Programmpunkt" onClose={onClose}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <div className="pair">
          <Field label="Was?">
            <input value={form.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Emoji">
            <input
              value={form.icon}
              maxLength={8}
              placeholder="🍕"
              onChange={(e) => set({ icon: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Wann?">
          <input
            type="datetime-local"
            value={toInput(form.at)}
            onChange={(e) => set({ at: fromInput(e.target.value) })}
          />
        </Field>
        <div className="pair">
          <Field label="Dauer in Minuten">
            <input
              value={form.minutes}
              inputMode="numeric"
              onChange={(e) => set({ minutes: e.target.value })}
            />
          </Field>
          <Field label="Ort">
            <input value={form.location} maxLength={60} onChange={(e) => set({ location: e.target.value })} />
          </Field>
        </div>
        <div className="actions">
          <Button
            kind="primary"
            type="submit"
            disabled={!form.title.trim() || !form.at}
            onClick={async () => {
              await act('schedule.save', {
                ...form,
                ...(item && { id: item.id }),
                minutes: form.minutes ? Number(form.minutes) : null,
              });
              onClose();
            }}
          >
            Speichern
          </Button>
          {item && (
            <Button
              kind="danger"
              confirm="Programmpunkt löschen?"
              onClick={async () => {
                await act('schedule.delete', { id: item.id });
                onClose();
              }}
            >
              Löschen
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

// --- games

const KINDS: Record<Game['kind'], string> = {
  pc: 'Computer',
  console: 'Konsole',
  irl: 'Echtes Leben',
  quiz: 'Quiz',
};

export function GamesAdmin() {
  const games = useSlice('games');
  const [edit, setEdit] = useState<Game | 'new' | null>(null);
  return (
    <>
      <h1>Spiele</h1>
      <p>
        Spiele für das Versus. Mit einer Steam-App-ID erkennt das System, ob jemand das Spiel gerade in einem
        Match oder nur zum Spaß spielt.
      </p>
      <Button kind="primary" onClick={() => setEdit('new')}>
        Spiel anlegen
      </Button>
      <div className="table-list">
        {games.map((g) => (
          <div key={g.id}>
            <span className="art">{g.icon}</span>
            <span className="who">
              <b>{g.name}</b>
              <small>
                {KINDS[g.kind]}
                {g.steamAppId && `, Steam ${g.steamAppId}`}
              </small>
            </span>
            <Button small onClick={() => setEdit(g)}>
              Bearbeiten
            </Button>
          </div>
        ))}
      </div>
      {edit && <GameForm game={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function GameForm({ game, onClose }: { game: Game | undefined; onClose: () => void }) {
  const [form, setForm] = useState({
    name: game?.name ?? '',
    kind: game?.kind ?? ('pc' as Game['kind']),
    icon: game?.icon ?? '🎮',
    app: game?.steamAppId ? String(game.steamAppId) : '',
    rules: game?.rules ?? '',
  });
  const seen = useSlice('stats').games.filter((g) => g.appId);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  // A pasted store link works as well as the plain number.
  const appId = form.app.match(/app\/(\d+)/)?.[1] ?? form.app.match(/^\d+$/)?.[0];
  return (
    <Modal title={game ? game.name : 'Spiel anlegen'} onClose={onClose}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <div className="pair">
          <Field label="Name">
            <input value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="Emoji">
            <input value={form.icon} maxLength={8} onChange={(e) => set({ icon: e.target.value })} />
          </Field>
        </div>
        <Field label="Art">
          <select value={form.kind} onChange={(e) => set({ kind: e.target.value as Game['kind'] })}>
            {Object.entries(KINDS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Steam (optional)" hint="App-ID oder Link zur Shop-Seite.">
          <input value={form.app} onChange={(e) => set({ app: e.target.value })} />
        </Field>
        {!form.app && seen.length > 0 && (
          <div className="choices">
            {seen.slice(0, 6).map((g) => (
              <button
                key={g.key}
                type="button"
                className="choice"
                onClick={() => set({ app: String(g.appId), name: form.name || g.name })}
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
        <Field label="Regeln (optional)">
          <textarea
            rows={4}
            value={form.rules}
            maxLength={4000}
            onChange={(e) => set({ rules: e.target.value })}
          />
        </Field>
        <div className="actions">
          <Button
            kind="primary"
            type="submit"
            disabled={!form.name.trim() || (form.app !== '' && !appId)}
            onClick={async () => {
              await act('game.save', {
                ...(game && { id: game.id }),
                name: form.name,
                kind: form.kind,
                icon: form.icon,
                rules: form.rules,
                steamAppId: appId ? Number(appId) : null,
              });
              onClose();
            }}
          >
            Speichern
          </Button>
          {game && (
            <Button
              kind="danger"
              confirm={`${game.name} löschen? Matches bleiben erhalten.`}
              onClick={async () => {
                await act('game.delete', { id: game.id });
                onClose();
              }}
            >
              Löschen
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

// --- projector

export function ScreenAdmin() {
  const { pinned, focus } = useSlice('screen');
  const settings = useSlice('settings');
  const extensions = useSlice('extensions');
  const matches = useSlice('matches').filter((m) => m.state === 'live' || m.state === 'lineup');
  const url = useJoinUrl();
  const [cheer, setCheer] = useState('');
  const name = (id: string) =>
    SCENE_NAMES[id] ??
    (id.startsWith('ext:')
      ? extensions.find((x) => x.id === id.slice(4))?.name
      : matches.find((m) => `match:${m.id}` === id)?.title) ??
    id;
  const save = (scenes: SceneConfig[]) => act('settings.save', { scenes });
  const move = (i: number, by: number) => {
    const next = [...settings.scenes];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s!);
    return save(next);
  };
  return (
    <>
      <h1>Beamer</h1>
      <p>
        Auf dem Beamer-Rechner <b className="num">{url.replace(/^https?:\/\//, '')}/screen</b> öffnen, dann
        „Ton an“ und „Vollbild“ anklicken.
      </p>
      <div className="actions">
        <Button kind="primary" onClick={() => act('screen.next')}>
          Nächste Szene
        </Button>
        {pinned && (
          <Button onClick={() => act('screen.pin', { scene: null })}>
            „{name(pinned)}“ nicht mehr festhalten
          </Button>
        )}
        <Button kind="quiet" onClick={() => act('screen.reload')}>
          Seite neu laden
        </Button>
      </div>
      {focus && !pinned && (
        <p className="note">
          Gerade zeigt die Erweiterung {name(focus.scene)} ihre Szene. Eine festgehaltene Szene hat Vorrang.
        </p>
      )}
      {matches.map((m) => (
        <Button key={m.id} small onClick={() => act('screen.pin', { scene: `match:${m.id}` })}>
          Match „{m.title}“ festhalten
        </Button>
      ))}
      <Section title="Szenen">
        <div className="table-list scenes">
          {settings.scenes.map((s, i) => (
            <div key={s.id} className={cx(!s.enabled && 'off', pinned === s.id && 'pinned')}>
              <Check
                label={name(s.id)}
                checked={s.enabled}
                onChange={(enabled) =>
                  void save(settings.scenes.map((x) => (x === s ? { ...s, enabled } : x)))
                }
              />
              <select
                aria-label={`Dauer ${name(s.id)}`}
                value={s.seconds}
                onChange={(e) =>
                  void save(
                    settings.scenes.map((x) => (x === s ? { ...s, seconds: Number(e.target.value) } : x)),
                  )
                }
              >
                {[...new Set([5, 10, 15, 20, 30, 45, 60, 120, s.seconds])]
                  .sort((a, b) => a - b)
                  .map((v) => (
                    <option key={v} value={v}>
                      {v} s
                    </option>
                  ))}
              </select>
              <Button
                small
                kind="quiet"
                aria-label="Nach oben"
                disabled={i === 0}
                onClick={() => move(i, -1)}
              >
                ↑
              </Button>
              <Button
                small
                kind="quiet"
                aria-label="Nach unten"
                disabled={i === settings.scenes.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </Button>
              <Button small onClick={() => act('screen.pin', { scene: pinned === s.id ? null : s.id })}>
                {pinned === s.id ? 'Lösen' : 'Festhalten'}
              </Button>
            </div>
          ))}
        </div>
      </Section>
      <Section title="Feiern">
        <form className="inline" onSubmit={(e) => e.preventDefault()}>
          <input
            value={cheer}
            maxLength={80}
            aria-label="Text"
            placeholder="z. B. Happy Birthday!"
            onChange={(e) => setCheer(e.target.value)}
          />
          <Button
            type="submit"
            disabled={!cheer.trim()}
            onClick={async () => {
              await act('screen.celebrate', { text: cheer });
              setCheer('');
            }}
          >
            Mit Konfetti zeigen
          </Button>
        </form>
      </Section>
      <Section title="QR-Code für Gäste">
        <div className="qr-small">
          <QrCode text={`${url}/join`} />
          <span className="num">{url}/join</span>
        </div>
      </Section>
    </>
  );
}

// --- extensions

export function ExtensionsAdmin({ detail }: { detail?: string | undefined }) {
  const extensions = useSlice('extensions');
  const current = extensions.find((x) => x.id === detail);
  const [form, setForm] = useState<Record<string, number | boolean | string>>({});
  if (current) {
    const values = { ...current.values, ...form };
    return (
      <>
        <Link href="/admin/extensions">← Alle Erweiterungen</Link>
        <h1>
          {current.icon} {current.name}
        </h1>
        {current.pages.admin && <ExtensionView id={current.id} part="Admin" />}
        {current.settings.length > 0 && (
          <Section title="Einstellungen">
            <form className="form" onSubmit={(e) => e.preventDefault()}>
              {current.settings.map((s) => {
                const v = values[s.key]!;
                const set = (x: number | boolean | string) => setForm({ ...form, [s.key]: x });
                if (s.type === 'boolean')
                  return <Check key={s.key} label={s.label} checked={v === true} onChange={set} />;
                return (
                  <Field key={s.key} label={s.label}>
                    {s.type === 'select' ? (
                      <select value={String(v)} onChange={(e) => set(e.target.value)}>
                        {s.options?.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={s.type === 'number' ? 'number' : 'text'}
                        value={String(v)}
                        onChange={(e) => set(s.type === 'number' ? Number(e.target.value) : e.target.value)}
                      />
                    )}
                  </Field>
                );
              })}
              <Button
                type="submit"
                done="Gespeichert"
                onClick={() => act('extension.configure', { id: current.id, values })}
              >
                Speichern
              </Button>
            </form>
          </Section>
        )}
      </>
    );
  }
  return (
    <>
      <h1>Erweiterungen</h1>
      <div className="table-list">
        {extensions.map((x) => (
          <div key={x.id}>
            <span className="art">{x.icon}</span>
            <span className="who">
              <b>{x.name}</b>
              <small>{x.description}</small>
              {x.error && <small className="error">{x.error}</small>}
            </span>
            {x.enabled && (
              <Link href={`/admin/extensions/${x.id}`} className="btn small">
                Öffnen
              </Link>
            )}
            <Button small onClick={() => act('extension.enable', { id: x.id, enabled: !x.enabled })}>
              {x.enabled ? 'Ausschalten' : 'Einschalten'}
            </Button>
          </div>
        ))}
        {extensions.length === 0 && <Empty>Keine Erweiterungen installiert.</Empty>}
      </div>
    </>
  );
}

// --- settings

export function SettingsAdmin() {
  const saved = useSlice('settings');
  const admin = useSlice('admin')!;
  const now = useNow(30_000);
  const [patch, setPatch] = useState<Partial<Settings>>({});
  const s = { ...saved, ...patch };
  const set = (p: Partial<Settings>) => setPatch({ ...patch, ...p });
  const [key, setKey] = useState('');
  const [passwords, setPasswords] = useState({ current: '', next: '' });
  const checkSteam = async (fn: () => Promise<{ ok: boolean; error: string | null }>) => {
    const r = await fn();
    if (!r.ok) throw new Error(r.error ?? 'Steam-Abfrage fehlgeschlagen');
  };
  return (
    <>
      <h1>Einstellungen</h1>
      <Section title="Veranstaltung">
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <Field label="Name">
            <input value={s.eventName} maxLength={60} onChange={(e) => set({ eventName: e.target.value })} />
          </Field>
          <Field label="Untertitel">
            <input value={s.tagline} maxLength={120} onChange={(e) => set({ tagline: e.target.value })} />
          </Field>
          <Field label="Ort">
            <input value={s.location} maxLength={80} onChange={(e) => set({ location: e.target.value })} />
          </Field>
          <div className="pair">
            <Field label="Beginn">
              <input
                type="datetime-local"
                value={toInput(s.startsAt)}
                onChange={(e) => set({ startsAt: fromInput(e.target.value) })}
              />
            </Field>
            <Field label="Ende">
              <input
                type="datetime-local"
                value={toInput(s.endsAt)}
                onChange={(e) => set({ endsAt: fromInput(e.target.value) })}
              />
            </Field>
          </div>
          <div className="pair">
            <Field label="Übliche Punkte pro Match">
              <input
                type="number"
                min={0}
                value={s.defaultPoints}
                onChange={(e) => set({ defaultPoints: Number(e.target.value) })}
              />
            </Field>
            <Field label="Bei Unentschieden" hint="Gilt für neue Ergebnisse.">
              <select
                value={s.drawRule}
                onChange={(e) => set({ drawRule: e.target.value as Settings['drawRule'] })}
              >
                <option value="split">Punkte teilen</option>
                <option value="none">Niemand bekommt Punkte</option>
                <option value="full">Alle bekommen die vollen Punkte</option>
              </select>
            </Field>
          </div>
          <Field
            label="Adresse für den QR-Code"
            hint="Leer lassen, dann wird die Adresse des Servers benutzt."
          >
            <input
              value={s.joinUrl}
              placeholder="http://…"
              onChange={(e) => set({ joinUrl: e.target.value })}
            />
          </Field>
          <Check
            label="Gäste dürfen sich selbst anlegen"
            checked={s.guestCanCreate}
            onChange={(guestCanCreate) => set({ guestCanCreate })}
          />
          <Check
            label="Gäste wählen ihr Team selbst"
            checked={s.guestCanPickTeam}
            onChange={(guestCanPickTeam) => set({ guestCanPickTeam })}
          />
          <Check
            label="Gäste dürfen ihr Profil später ändern"
            checked={s.guestCanEditOwn}
            onChange={(guestCanEditOwn) => set({ guestCanEditOwn })}
          />
          <Check
            label="MVP-Wahl nach jedem Match"
            checked={s.mvpVoting}
            onChange={(mvpVoting) => set({ mvpVoting })}
          />
          <Check
            label="Geräte im Netz erkennen"
            hint="Fragt regelmäßig, welche Geräte im gleichen Netz antworten."
            checked={s.networkScan}
            onChange={(networkScan) => set({ networkScan })}
          />
          <Check
            label="Steam abfragen"
            checked={s.steamPolling}
            onChange={(steamPolling) => set({ steamPolling })}
          />
          <Button
            kind="primary"
            type="submit"
            disabled={Object.keys(patch).length === 0}
            done="Gespeichert"
            onClick={async () => {
              await act('settings.save', patch);
              setPatch({});
            }}
          >
            Speichern
          </Button>
        </form>
      </Section>
      <Section title="Steam">
        <p>
          {!admin.steam.keyPresent
            ? 'Es ist noch kein API-Schlüssel hinterlegt.'
            : admin.steam.error
              ? `Fehler: ${admin.steam.error}`
              : admin.steam.lastOk
                ? `Funktioniert, zuletzt abgefragt ${relative(admin.steam.lastOk, now)}.`
                : 'Schlüssel vorhanden, noch keine Abfrage.'}
        </p>
        <form className="inline" onSubmit={(e) => e.preventDefault()}>
          <input
            type="password"
            value={key}
            autoComplete="off"
            aria-label="Steam-API-Schlüssel"
            placeholder="Neuer API-Schlüssel"
            onChange={(e) => setKey(e.target.value)}
          />
          <Button
            type="submit"
            disabled={!key.trim()}
            done="Schlüssel gespeichert"
            onClick={async () => {
              await checkSteam(() => act('steam.key', { key }));
              setKey('');
            }}
          >
            Speichern
          </Button>
          <Button done="Steam antwortet" onClick={() => checkSteam(() => act('steam.poll'))}>
            Jetzt abfragen
          </Button>
        </form>
      </Section>
      <Section title="Daten">
        <p>
          {admin.backup.count} Sicherungen
          {admin.backup.lastAt && `, letzte ${relative(admin.backup.lastAt, now)}`}. {admin.clients} Geräte
          sind gerade verbunden.
        </p>
        <div className="actions">
          <Button onClick={() => act('backup.now')} done="Gesichert">
            Jetzt sichern
          </Button>
          <a className="btn" href="/api/export.json">
            Alles als JSON
          </a>
          <a className="btn" href="/api/recap.html" download="rueckblick.html">
            Rückblick als Datei
          </a>
        </div>
      </Section>
      <Section title="Zugang">
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <Field label="Aktuelles Passwort">
            <input
              type="password"
              autoComplete="current-password"
              value={passwords.current}
              onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
            />
          </Field>
          <Field
            label="Neues Passwort"
            hint="Mindestens 8 Zeichen. Alle anderen Admin-Anmeldungen enden damit."
          >
            <input
              type="password"
              autoComplete="new-password"
              value={passwords.next}
              onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
            />
          </Field>
          <div className="actions">
            <Button
              type="submit"
              disabled={!passwords.current || passwords.next.length < 8}
              done="Passwort geändert"
              onClick={async () => {
                await act('admin.password', passwords);
                setPasswords({ current: '', next: '' });
                reconnect();
              }}
            >
              Passwort ändern
            </Button>
            <Button
              kind="quiet"
              onClick={async () => {
                await act('admin.logout');
                reconnect();
              }}
            >
              Abmelden
            </Button>
          </div>
        </form>
      </Section>
      <Section title="Letzte Änderungen">
        <ul className="list">
          {admin.audit.map((a, i) => (
            <li key={i}>
              <span className="num">{dayTime(a.at)}</span> {a.who}: {a.action} {a.detail}
            </li>
          ))}
        </ul>
        {admin.audit.length === 0 && <Empty>Noch keine Einträge.</Empty>}
      </Section>
    </>
  );
}
