import { useState } from 'react';
import type { Game, Id, Match } from '../../../shared/types.ts';
import { attendsOn, displayName, formatLabel } from '../../../shared/util.ts';
import { dayTime, fromInput, points, toInput } from '../format.ts';
import { act, serverNow, useSlice } from '../live.ts';
import { MatchRow, useAgenda } from '../match.tsx';
import {
  Avatar,
  Button,
  cx,
  Empty,
  Field,
  Modal,
  ScoreBoard,
  Section,
  STATE_LABEL,
  sideOf,
  teamVars,
  useGame,
} from '../ui.tsx';

export function NowAdmin() {
  const matches = useSlice('matches');
  const agenda = useAgenda();
  const running = matches.filter((m) => m.state === 'live' || m.state === 'lineup');
  const [create, setCreate] = useState(false);
  const planned = matches.filter((m) => m.state === 'planned');
  const soon = [
    ...agenda.flatMap((a) => (a.match ? [a.match] : [])),
    ...planned.filter((m) => !m.scheduledAt),
  ].slice(0, 5);
  return (
    <>
      <h1>Jetzt</h1>
      <ScoreBoard />
      <Button kind="primary" onClick={() => setCreate(true)}>
        Neues Match starten
      </Button>
      {create && <MatchForm live onClose={() => setCreate(false)} />}
      {running.map((m) => (
        <MatchControl key={m.id} match={m} />
      ))}
      {running.length === 0 && <Empty>Gerade läuft kein Match.</Empty>}
      <Section title="Bereit zum Aufrufen">
        {soon.map((m) => (
          <div key={m.id} className="row">
            <MatchRow match={m} />
            <Button small onClick={() => act('match.state', { id: m.id, state: 'lineup' })}>
              Aufrufen
            </Button>
          </div>
        ))}
        {soon.length === 0 && <Empty>Kein geplantes Match übrig.</Empty>}
      </Section>
    </>
  );
}

/** Everything needed to run one match, in the order it happens. */
export function MatchControl({ match: m }: { match: Match }) {
  const teams = useSlice('teams');
  const game = useGame(m.gameId);
  const [edit, setEdit] = useState(false);
  const [lineup, setLineup] = useState(m.state === 'lineup' && m.players.length === 0);
  const editable = m.state === 'live' || m.state === 'done';
  const setScore = (teamId: Id, value: number) => {
    const scores = { ...m.scores, [teamId]: Math.max(0, value) };
    return m.state === 'done'
      ? act('match.finish', { id: m.id, scores })
      : act('match.scores', { id: m.id, scores });
  };
  const missing = teams.filter((t) => m.teamSize > 0 && sideOf(m, t.id).length !== m.teamSize);
  return (
    <article className="control">
      <header>
        <span className={cx('state', m.state)}>{STATE_LABEL[m.state]}</span>
        <h2>{m.title}</h2>
        <small>
          {[game?.name, formatLabel(m), `${points(m.points)} Punkte`, m.scheduledAt && dayTime(m.scheduledAt)]
            .filter(Boolean)
            .join(', ')}
        </small>
        <Button small kind="quiet" onClick={() => setEdit(true)}>
          Bearbeiten
        </Button>
      </header>
      <div className="control-teams">
        {teams.map((t) => (
          <div key={t.id} style={teamVars(t)}>
            <b>{t.name}</b>
            <span className="names">
              <LineupNames ids={sideOf(m, t.id)} />
            </span>
            {editable && (
              <span className="stepper">
                <Button
                  aria-label={`${t.name} minus`}
                  onClick={() => setScore(t.id, (m.scores[t.id] ?? 0) - 1)}
                >
                  −
                </Button>
                <ScoreInput
                  key={m.scores[t.id] ?? 0}
                  label={`Stand ${t.name}`}
                  value={m.scores[t.id] ?? 0}
                  onSave={(v) => setScore(t.id, v)}
                />
                <Button
                  aria-label={`${t.name} plus`}
                  onClick={() => setScore(t.id, (m.scores[t.id] ?? 0) + 1)}
                >
                  +
                </Button>
              </span>
            )}
          </div>
        ))}
      </div>
      {missing.length > 0 && m.state === 'lineup' && (
        <p className="note">
          Noch nicht vollzählig:{' '}
          {missing.map((t) => `${t.name} ${sideOf(m, t.id).length}/${m.teamSize}`).join(', ')}
        </p>
      )}
      <div className="actions">
        <Button onClick={() => setLineup(true)}>Aufstellung</Button>
        {(m.state === 'planned' || m.state === 'idea' || m.state === 'cancelled') && (
          <Button kind="primary" onClick={() => act('match.state', { id: m.id, state: 'lineup' })}>
            Aufrufen
          </Button>
        )}
        {m.state === 'lineup' && (
          <Button kind="primary" onClick={() => act('match.state', { id: m.id, state: 'live' })}>
            Match starten
          </Button>
        )}
        {m.state === 'live' && (
          <Button kind="primary" onClick={() => act('match.finish', { id: m.id, scores: m.scores })}>
            Beenden, Stand gilt
          </Button>
        )}
        {m.state === 'live' &&
          teams.map((t) => (
            <Button
              key={t.id}
              className="team-btn"
              style={teamVars(t)}
              confirm={`Match beenden mit Sieg für ${t.name}?`}
              onClick={() => act('match.finish', { id: m.id, scores: m.scores, winnerTeamId: t.id })}
            >
              Sieg {t.name}
            </Button>
          ))}
        {(m.state === 'lineup' || m.state === 'live') && (
          <Button
            kind="quiet"
            {...(m.state === 'live' && { confirm: 'Match zurück auf „geplant“ setzen?' })}
            onClick={() => act('match.state', { id: m.id, state: 'planned' })}
          >
            Zurückstellen
          </Button>
        )}
        {m.state === 'done' && (
          <Button
            kind="quiet"
            confirm="Match wieder öffnen? Die Punkte werden bis zum neuen Ergebnis abgezogen."
            onClick={() => act('match.state', { id: m.id, state: 'live' })}
          >
            Wieder öffnen
          </Button>
        )}
      </div>
      {edit && <MatchForm match={m} onClose={() => setEdit(false)} />}
      {lineup && <LineupPicker match={m} onClose={() => setLineup(false)} />}
    </article>
  );
}

function ScoreInput({
  value,
  label,
  onSave,
}: {
  value: number;
  label: string;
  onSave: (v: number) => unknown;
}) {
  const [text, setText] = useState(String(value));
  const save = () => {
    const v = Number(text.replace(',', '.'));
    if (text.trim() && Number.isFinite(v)) {
      if (v !== value) void onSave(v);
    } else setText(String(value));
  };
  return (
    <input
      className="num"
      inputMode="decimal"
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

function LineupNames({ ids }: { ids: Id[] }) {
  const people = useSlice('people');
  if (ids.length === 0) return <>Noch niemand</>;
  return (
    <>
      {ids
        .map((id) => people.find((p) => p.id === id))
        .map((p) => (p ? displayName(p) : '?'))
        .join(', ')}
    </>
  );
}

/** Shows who is here and who has played least, so nobody is forgotten. */
function LineupPicker({ match: m, onClose }: { match: Match; onClose: () => void }) {
  const teams = useSlice('teams');
  const people = useSlice('people');
  const matches = useSlice('matches');
  const presence = useSlice('presence');
  const [picked, setPicked] = useState(m.players);
  const busy = new Set(
    matches
      .filter((x) => x.id !== m.id && (x.state === 'live' || x.state === 'lineup'))
      .flatMap((x) => x.players.map((p) => p.personId)),
  );
  const played = (id: Id) =>
    matches.filter(
      (x) => (x.state === 'done' || x.state === 'live') && x.players.some((p) => p.personId === id),
    ).length;
  const here = (id: Id) => (presence[id]?.status ?? 'offline') !== 'offline';
  const candidates = (teamId: Id) =>
    people
      .filter((p) => p.teamId === teamId)
      .sort((a, b) => Number(here(b.id)) - Number(here(a.id)) || played(a.id) - played(b.id));
  const count = (teamId: Id) => picked.filter((p) => p.teamId === teamId).length;

  const fill = () => {
    const anyoneHere = people.some((p) => here(p.id));
    setPicked(
      teams.flatMap((t) => {
        const pool = candidates(t.id)
          .filter((p) => (!anyoneHere || here(p.id)) && !busy.has(p.id) && attendsOn(p, serverNow()))
          .map((p) => ({ p, n: played(p.id), r: Math.random() }))
          .sort((a, b) => a.n - b.n || a.r - b.r);
        return pool.slice(0, m.teamSize || pool.length).map(({ p }) => ({ personId: p.id, teamId: t.id }));
      }),
    );
  };
  return (
    <Modal title={`Aufstellung: ${m.title}`} onClose={onClose}>
      <p>
        {formatLabel(m)}. Die Zahl zeigt, wie oft jemand schon gespielt hat.{' '}
        <Button small onClick={fill}>
          {m.teamSize === 0 ? 'Alle Anwesenden' : 'Fair auslosen'}
        </Button>
      </p>
      <div className="lineup">
        {teams.map((t) => (
          <div key={t.id} style={teamVars(t)}>
            <h3>
              {t.name}{' '}
              <span className="num">
                {count(t.id)}
                {m.teamSize > 0 && `/${m.teamSize}`}
              </span>
            </h3>
            {candidates(t.id).map((p) => {
              const on = picked.some((x) => x.personId === p.id);
              const full = m.teamSize > 0 && count(t.id) >= m.teamSize;
              return (
                <button
                  key={p.id}
                  type="button"
                  className={cx('btn pick', on && 'on', !here(p.id) && 'away')}
                  aria-pressed={on}
                  disabled={!on && full}
                  onClick={() =>
                    setPicked(
                      on
                        ? picked.filter((x) => x.personId !== p.id)
                        : [...picked, { personId: p.id, teamId: t.id }],
                    )
                  }
                >
                  <Avatar person={p} size={32} presence />
                  <span>
                    {displayName(p)}
                    {busy.has(p.id) && <small>spielt gerade ein Match</small>}
                    {!attendsOn(p, serverNow()) && <small>heute nicht dabei</small>}
                  </span>
                  <b className="num">{played(p.id)}</b>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="actions">
        <Button
          kind="primary"
          onClick={async () => {
            await act('match.lineup', { id: m.id, players: picked });
            onClose();
          }}
        >
          Speichern
        </Button>
      </div>
    </Modal>
  );
}

const SIZES = [1, 2, 3, 4, 5, 0];

export function MatchForm({
  match: m,
  live = false,
  onClose,
}: {
  match?: Match;
  /** Goes straight to the lineup. */
  live?: boolean;
  onClose: () => void;
}) {
  const games = useSlice('games');
  const settings = useSlice('settings');
  const [form, setForm] = useState({
    title: m?.title ?? '',
    gameId: m?.gameId ?? null,
    teamSize: m?.teamSize ?? 1,
    scheduledAt: m?.scheduledAt ?? null,
    location: m?.location ?? '',
    points: String(m?.points ?? settings.defaultPoints),
    bestOf: String(m?.bestOf ?? 1),
    note: m?.note ?? '',
    idea: m?.state === 'idea',
  });
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const game: Game | undefined = games.find((g) => g.id === form.gameId);
  const save = async () => {
    const { idea, ...rest } = form;
    const { id } = await act<{ id: number }>('match.save', {
      ...(m && { id: m.id }),
      ...rest,
      points: Number(form.points.replace(',', '.')),
      bestOf: Number(form.bestOf),
      ...(!m && { state: live ? 'lineup' : idea ? 'idea' : 'planned' }),
    });
    if (m && (m.state === 'idea' || m.state === 'planned') && idea !== (m.state === 'idea'))
      await act('match.state', { id, state: idea ? 'idea' : 'planned' });
    onClose();
  };
  return (
    <Modal title={m ? 'Match bearbeiten' : live ? 'Neues Match starten' : 'Match planen'} onClose={onClose}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <fieldset className="choices">
          <legend>Spiel</legend>
          {[...games, null].map((g) => (
            <button
              key={g?.id ?? 0}
              type="button"
              className={cx('choice', form.gameId === (g?.id ?? null) && 'on')}
              aria-pressed={form.gameId === (g?.id ?? null)}
              onClick={() => set({ gameId: g?.id ?? null })}
            >
              {g ? `${g.icon} ${g.name}` : 'Anderes'}
            </button>
          ))}
        </fieldset>
        <Field label={game ? 'Titel (optional)' : 'Titel'}>
          <input
            value={form.title}
            maxLength={80}
            placeholder={game?.name ?? 'z. B. Armdrücken'}
            onChange={(e) => set({ title: e.target.value })}
          />
        </Field>
        <fieldset className="choices">
          <legend>Format</legend>
          {SIZES.map((s) => (
            <button
              key={s}
              type="button"
              className={cx('choice', form.teamSize === s && 'on')}
              aria-pressed={form.teamSize === s}
              onClick={() => set({ teamSize: s })}
            >
              {formatLabel({ teamSize: s })}
            </button>
          ))}
        </fieldset>
        <div className="pair">
          <Field label="Punkte für den Sieg">
            <input
              value={form.points}
              inputMode="decimal"
              onChange={(e) => set({ points: e.target.value })}
            />
          </Field>
          <Field label="Best of">
            <input
              value={form.bestOf}
              inputMode="numeric"
              onChange={(e) => set({ bestOf: e.target.value })}
            />
          </Field>
        </div>
        {!live && (
          <Field label="Beginn (optional)">
            <input
              type="datetime-local"
              value={toInput(form.scheduledAt)}
              onChange={(e) => set({ scheduledAt: fromInput(e.target.value) })}
            />
          </Field>
        )}
        <Field label="Ort (optional)">
          <input value={form.location} maxLength={60} onChange={(e) => set({ location: e.target.value })} />
        </Field>
        <Field label="Notiz (optional)">
          <textarea
            value={form.note}
            maxLength={1000}
            rows={2}
            onChange={(e) => set({ note: e.target.value })}
          />
        </Field>
        {!live && (!m || m.state === 'idea' || m.state === 'planned') && (
          <label className="check">
            <input type="checkbox" checked={form.idea} onChange={(e) => set({ idea: e.target.checked })} />
            <span>
              Nur eine Idee
              <small>Zählt noch nicht zu den offenen Punkten.</small>
            </span>
          </label>
        )}
        <div className="actions">
          <Button kind="primary" type="submit" disabled={!form.gameId && !form.title.trim()} onClick={save}>
            {live ? 'Weiter zur Aufstellung' : 'Speichern'}
          </Button>
          {m && (
            <Button
              kind="danger"
              confirm={`„${m.title}“ wirklich löschen?${m.state === 'done' ? ' Die Punkte gehen verloren.' : ''}`}
              onClick={async () => {
                await act('match.delete', { id: m.id });
                onClose();
              }}
            >
              Löschen
            </Button>
          )}
          {m?.state === 'planned' && (
            <Button
              onClick={async () => {
                await act('match.state', { id: m.id, state: 'cancelled' });
                onClose();
              }}
            >
              Absagen
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function MatchesAdmin() {
  const matches = useSlice('matches');
  const [create, setCreate] = useState(false);
  const [open, setOpen] = useState<Id | null>(null);
  const groups: [string, Match['state'][]][] = [
    ['Läuft', ['live', 'lineup']],
    ['Geplant', ['planned']],
    ['Ideen', ['idea']],
    ['Beendet', ['done']],
    ['Abgesagt', ['cancelled']],
  ];
  return (
    <>
      <h1>Matches</h1>
      <Button kind="primary" onClick={() => setCreate(true)}>
        Match planen
      </Button>
      {create && <MatchForm onClose={() => setCreate(false)} />}
      {groups.map(([title, states]) => {
        const list = matches.filter((m) => states.includes(m.state));
        if (list.length === 0) return null;
        return (
          <Section key={title} title={title} aside={<span>{list.length}</span>}>
            {list.map((m) =>
              open === m.id || m.state === 'live' || m.state === 'lineup' ? (
                <MatchControl key={m.id} match={m} />
              ) : (
                <div key={m.id} className="row">
                  <MatchRow match={m} />
                  <Button small onClick={() => setOpen(m.id)}>
                    Öffnen
                  </Button>
                </div>
              ),
            )}
          </Section>
        );
      })}
      {matches.length === 0 && <Empty>Plane das erste Match oder starte spontan eins unter „Jetzt“.</Empty>}
    </>
  );
}
