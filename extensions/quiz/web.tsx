import {
  Avatar,
  AvatarRow,
  Button,
  cx,
  Empty,
  Field,
  Modal,
  Section,
  teamVars,
  useExtension,
  useMyself,
  useNow,
  useSlice,
} from '@lanton/web';
import { useState } from 'react';
import type { Question, Quiz } from './logic.ts';
import type { AdminView, Mine, PublicState } from './types.ts';
import './style.css';

const LETTERS = 'ABCDEF';
const useQuiz = () => useExtension<PublicState, Mine, AdminView>();
const nameOf = (p: { name: string; nickname: string | null } | undefined) => p?.nickname || p?.name || '?';

function TimeBar({ endsAt, limitMs }: { endsAt: number; limitMs: number }) {
  const now = useNow(200);
  const left = Math.max(0, endsAt - now);
  return (
    <div className={cx('quiz-time', left < 5000 && 'hurry')}>
      <i style={{ width: `${Math.min(100, (left / limitMs) * 100)}%` }} />
      <b>{Math.ceil(left / 1000)}</b>
    </div>
  );
}

function Ranking({ state, max }: { state: PublicState; max: number }) {
  const people = useSlice('people');
  const list = Object.entries(state.scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max);
  return (
    <ol className="quiz-rank">
      {list.map(([id, points]) => {
        const p = people.find((x) => x.id === Number(id));
        const gain = state.reveal?.gains[id];
        return (
          <li key={id}>
            <Avatar person={p} size="2.2em" />
            <span>{nameOf(p)}</span>
            {gain ? <em>+{gain}</em> : null}
            <b>{points}</b>
          </li>
        );
      })}
    </ol>
  );
}

function TeamScores({ state }: { state: PublicState }) {
  return (
    <div className="quiz-teams">
      {useSlice('teams').map((t) => (
        <span key={t.id} style={teamVars(t)}>
          {t.name} <b>{state.teams[t.id] ?? 0}</b>
        </span>
      ))}
    </div>
  );
}

export function Guest() {
  const { state, mine, act } = useQuiz();
  const me = useMyself();
  const people = useSlice('people');
  const [guess, setGuess] = useState('');
  if (!state || state.phase === 'idle') {
    return (
      <>
        <h1>Quiz</h1>
        <Empty>Gerade läuft kein Quiz. Sobald es losgeht, geht es hier weiter.</Empty>
      </>
    );
  }
  if (!me) {
    return (
      <>
        <h1>{state.title}</h1>
        <p>Zum Mitspielen brauchst du ein Profil.</p>
        <a className="btn primary" href="/join">
          Profil anlegen
        </a>
      </>
    );
  }
  const q = state.question;
  const gain = state.reveal?.gains[me.id];
  return (
    <div className="quiz-guest">
      <small>
        {state.title}
        {q && `, Frage ${state.index + 1} von ${state.total}`}
      </small>
      {state.phase === 'lobby' && (
        <>
          <h1>Gleich geht es los</h1>
          {state.joined.includes(me.id) ? (
            <p>Du bist dabei. Lass diese Seite offen.</p>
          ) : (
            <Button kind="primary" onClick={() => act('join')}>
              Ich bin dabei
            </Button>
          )}
          <AvatarRow ids={state.joined} size={44} max={20} />
        </>
      )}
      {q && <h1>{q.text}</h1>}
      {q?.endsAt && state.phase === 'question' && <TimeBar endsAt={q.endsAt} limitMs={q.limitMs} />}
      {q?.type === 'choice' && (
        <div className="quiz-options">
          {q.options.map((o, i) => (
            <Button
              key={o}
              className={cx(
                `o${i}`,
                mine?.value === i && 'mine',
                state.reveal && (state.reveal.correctOption === i ? 'right' : 'wrong'),
              )}
              disabled={state.phase !== 'question' || !!mine}
              onClick={() => act('answer', { index: state.index, value: i })}
            >
              <b>{LETTERS[i]}</b>
              <span>{o}</span>
            </Button>
          ))}
        </div>
      )}
      {q?.type === 'estimate' && state.phase === 'question' && (
        <form className="form" onSubmit={(e) => e.preventDefault()}>
          <Field label={`Deine Schätzung${q.unit ? ` in ${q.unit}` : ''}`}>
            <input
              value={guess}
              inputMode="decimal"
              autoComplete="off"
              onChange={(e) => setGuess(e.target.value)}
            />
          </Field>
          <Button
            kind="primary"
            type="submit"
            disabled={!guess.trim() || !Number.isFinite(Number(guess.replace(',', '.')))}
            onClick={() => act('answer', { index: state.index, value: Number(guess.replace(',', '.')) })}
          >
            {mine ? 'Schätzung ändern' : 'Abgeben'}
          </Button>
          {mine && <p>Abgegeben: {mine.value.toLocaleString('de-DE')}</p>}
        </form>
      )}
      {q?.type === 'buzzer' && state.phase === 'question' && (
        <button
          type="button"
          className={cx('quiz-buzzer', state.buzz === me.id && 'mine')}
          disabled={state.buzz !== null || state.locked.includes(me.id)}
          onPointerDown={() => void act('buzz', { index: state.index }).catch(() => {})}
        >
          {state.buzz === me.id
            ? 'Du bist dran!'
            : state.buzz !== null
              ? `${nameOf(people.find((p) => p.id === state.buzz))} war schneller`
              : state.locked.includes(me.id)
                ? 'Gesperrt'
                : 'BUZZ'}
        </button>
      )}
      {state.reveal && (
        <p className="quiz-result">
          Richtig: <b>{state.reveal.answer}</b>
          <br />
          {gain ? `Du bekommst ${gain} Punkte.` : 'Diesmal keine Punkte für dich.'}
        </p>
      )}
      {(state.phase === 'reveal' || state.phase === 'final') && (
        <>
          {state.phase === 'final' && <h1>Endstand</h1>}
          <TeamScores state={state} />
          <Ranking state={state} max={20} />
        </>
      )}
    </div>
  );
}

export function Screen() {
  const { state } = useQuiz();
  const people = useSlice('people');
  if (!state || state.phase === 'idle') {
    return (
      <div className="quiz-screen center">
        <h1>Quiz</h1>
        <p>Gleich ist Showtime.</p>
      </div>
    );
  }
  const q = state.question;
  if (state.phase === 'lobby') {
    return (
      <div className="quiz-screen center">
        <h1>{state.title}</h1>
        <p>Handy raus, Seite öffnen und auf „Quiz läuft“ tippen.</p>
        <AvatarRow ids={state.joined} size="calc(var(--u) * 7)" max={14} />
      </div>
    );
  }
  if (state.phase === 'final' || !q) {
    return (
      <div className="quiz-screen">
        <h1>Endstand</h1>
        <TeamScores state={state} />
        <Ranking state={state} max={8} />
      </div>
    );
  }
  const buzzer = people.find((p) => p.id === state.buzz);
  const top = Math.max(1, ...(state.reveal?.counts ?? []));
  return (
    <div className="quiz-screen">
      <small>
        Frage {state.index + 1} von {state.total}
      </small>
      <h1>{q.text}</h1>
      {q.endsAt && state.phase === 'question' && <TimeBar endsAt={q.endsAt} limitMs={q.limitMs} />}
      {q.type === 'choice' && (
        <div className="quiz-options">
          {q.options.map((o, i) => (
            <div
              key={o}
              className={cx(
                'btn',
                `o${i}`,
                state.reveal && (state.reveal.correctOption === i ? 'right' : 'wrong'),
              )}
            >
              <b>{LETTERS[i]}</b>
              <span>{o}</span>
              {state.reveal && (
                <em style={{ opacity: 0.55 + 0.45 * ((state.reveal.counts[i] ?? 0) / top) }}>
                  {state.reveal.counts[i]}×
                </em>
              )}
            </div>
          ))}
        </div>
      )}
      {q.type === 'buzzer' && state.phase === 'question' && (
        <div className="quiz-buzzed">
          {buzzer ? (
            <>
              <Avatar person={buzzer} size="calc(var(--u) * 14)" />
              <b>{nameOf(buzzer)}</b>
            </>
          ) : (
            <b>Wer zuerst buzzert …</b>
          )}
        </div>
      )}
      {state.reveal && q.type !== 'choice' && (
        <div className="quiz-solution">
          <b>{state.reveal.answer}</b>
          {state.reveal.guesses.slice(0, 5).map((g) => {
            const p = people.find((x) => x.id === g.personId);
            return (
              <span key={g.personId}>
                <Avatar person={p} size="calc(var(--u) * 4)" /> {nameOf(p)}: {g.value.toLocaleString('de-DE')}
              </span>
            );
          })}
        </div>
      )}
      <footer>
        {state.phase === 'question' && q.type !== 'buzzer' && (
          <span>
            {state.answered.length} von {Math.max(state.joined.length, state.answered.length)} haben
            geantwortet
          </span>
        )}
        <TeamScores state={state} />
      </footer>
    </div>
  );
}

export function Admin() {
  const { state, admin, act } = useQuiz();
  const matches = useSlice('matches').filter((m) => m.state !== 'done' && m.state !== 'cancelled');
  const people = useSlice('people');
  const [match, setMatch] = useState('');
  const [edit, setEdit] = useState<Quiz | 'new' | null>(null);
  if (!state || !admin) return null;
  if (state.phase !== 'idle') {
    const buzzer = people.find((p) => p.id === state.buzz);
    const last = state.index + 1 >= state.total;
    const linked = matches.find((m) => m.id === state.matchId);
    return (
      <div className="control">
        <h2>{state.title}</h2>
        {state.question ? (
          <>
            <p>
              Frage {state.index + 1} von {state.total}: <b>{state.question.text}</b>
              <br />
              Lösung: <b>{admin.answer}</b>
            </p>
            {state.phase === 'question' && state.question.type !== 'buzzer' && (
              <p>
                {state.answered.length} von {state.joined.length} haben geantwortet.
              </p>
            )}
          </>
        ) : (
          <p>{state.phase === 'lobby' ? `${state.joined.length} sind dabei.` : 'Das Quiz ist vorbei.'}</p>
        )}
        {state.question?.type === 'buzzer' && state.phase === 'question' && (
          <p>{buzzer ? `${nameOf(buzzer)} hat gebuzzert.` : 'Noch niemand hat gebuzzert.'}</p>
        )}
        <div className="actions">
          {buzzer && state.phase === 'question' && (
            <>
              <Button kind="primary" onClick={() => act('judge', { correct: true })}>
                Richtig
              </Button>
              <Button onClick={() => act('judge', { correct: false })}>Falsch</Button>
            </>
          )}
          {state.phase !== 'final' && (
            <Button kind={buzzer ? 'plain' : 'primary'} onClick={() => act('next')}>
              {state.phase === 'lobby'
                ? 'Erste Frage'
                : state.phase === 'question'
                  ? 'Auflösen'
                  : last
                    ? 'Endstand zeigen'
                    : 'Nächste Frage'}
            </Button>
          )}
          {state.phase === 'final' && linked && (
            <Button kind="primary" onClick={() => act('stop', { useResult: true })}>
              Als Ergebnis für „{linked.title}“ eintragen
            </Button>
          )}
          <Button
            kind="quiet"
            {...(state.phase !== 'final' && { confirm: 'Quiz wirklich abbrechen?' })}
            onClick={() => act('stop', { useResult: false })}
          >
            {state.phase === 'final' ? 'Schließen' : 'Abbrechen'}
          </Button>
        </div>
        <TeamScores state={state} />
      </div>
    );
  }
  return (
    <>
      {matches.length > 0 && (
        <Field
          label="Zählt für ein Versus-Match?"
          hint="Dann lässt sich das Ergebnis am Ende direkt eintragen."
        >
          <select value={match} onChange={(e) => setMatch(e.target.value)}>
            <option value="">Nein, nur zum Spaß</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Section title="Deine Quizze">
        <div className="table-list">
          {admin.quizzes.map((q) => (
            <div key={q.id}>
              <span className="who">
                <b>{q.title}</b>
                <small>{q.questions.length} Fragen</small>
              </span>
              <Button
                small
                kind="primary"
                onClick={() => act('start', { quizId: q.id, matchId: match ? Number(match) : null })}
              >
                Starten
              </Button>
              <Button small onClick={() => setEdit(q)}>
                Bearbeiten
              </Button>
              <Button
                small
                kind="quiet"
                confirm={`„${q.title}“ löschen?`}
                onClick={() => act('delete', { id: q.id })}
              >
                Löschen
              </Button>
            </div>
          ))}
        </div>
        <div className="actions">
          <Button onClick={() => setEdit('new')}>Neues Quiz</Button>
        </div>
      </Section>
      {edit && <Editor quiz={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

const PROMPT = `Erstelle ein Quiz als JSON-Liste, ohne weiteren Text. Thema: …
Drei Fragetypen sind möglich:
{"type":"choice","text":"Frage?","options":["A","B","C","D"],"answer":0}   (answer zählt ab 0)
{"type":"estimate","text":"Wie viele …?","answer":42,"unit":"Meter"}
{"type":"buzzer","text":"Frage?","answer":"Lösung"}
Optional pro Frage: "seconds":30. Bitte 10 Fragen, gemischt, auf Deutsch.`;

const blank = (type: Question['type']): Question =>
  type === 'choice'
    ? { type, text: '', options: ['', '', '', ''], answer: 0 }
    : type === 'estimate'
      ? { type, text: '', answer: 0, unit: '' }
      : { type, text: '', answer: '' };

function Editor({ quiz, onClose }: { quiz: Quiz | undefined; onClose: () => void }) {
  const { act } = useQuiz();
  const [title, setTitle] = useState(quiz?.title ?? '');
  const [questions, setQuestions] = useState<Question[]>(quiz?.questions ?? []);
  const [json, setJson] = useState('');
  const [importing, setImporting] = useState(false);
  const change = (i: number, q: Question) => setQuestions(questions.map((x, k) => (k === i ? q : x)));
  return (
    <Modal title={quiz ? 'Quiz bearbeiten' : 'Neues Quiz'} onClose={onClose}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Titel">
          <input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        {questions.map((q, i) => (
          <fieldset key={i} className="quiz-edit">
            <legend>
              {i + 1}. {{ choice: 'Auswahl', estimate: 'Schätzfrage', buzzer: 'Buzzer' }[q.type]}{' '}
              <Button small kind="quiet" onClick={() => setQuestions(questions.filter((_, k) => k !== i))}>
                Entfernen
              </Button>
            </legend>
            <input
              aria-label="Frage"
              placeholder="Frage"
              value={q.text}
              onChange={(e) => change(i, { ...q, text: e.target.value })}
            />
            {q.type === 'choice' &&
              q.options.map((o, k) => (
                <div key={k} className="inline">
                  <input
                    type="radio"
                    aria-label={`Antwort ${LETTERS[k]} ist richtig`}
                    name={`right${i}`}
                    checked={q.answer === k}
                    onChange={() => change(i, { ...q, answer: k })}
                  />
                  <input
                    aria-label={`Antwort ${LETTERS[k]}`}
                    placeholder={`Antwort ${LETTERS[k]}`}
                    value={o}
                    onChange={(e) =>
                      change(i, { ...q, options: q.options.map((x, n) => (n === k ? e.target.value : x)) })
                    }
                  />
                </div>
              ))}
            {q.type === 'estimate' && (
              <div className="pair">
                <input
                  type="number"
                  step="any"
                  aria-label="Lösung"
                  value={q.answer}
                  onChange={(e) => change(i, { ...q, answer: Number(e.target.value) })}
                />
                <input
                  aria-label="Einheit"
                  placeholder="Einheit"
                  value={q.unit ?? ''}
                  onChange={(e) => change(i, { ...q, unit: e.target.value })}
                />
              </div>
            )}
            {q.type === 'buzzer' && (
              <input
                aria-label="Lösung"
                placeholder="Lösung, sieht nur die Quizleitung"
                value={q.answer}
                onChange={(e) => change(i, { ...q, answer: e.target.value })}
              />
            )}
          </fieldset>
        ))}
        <div className="choices">
          <Button onClick={() => setQuestions([...questions, blank('choice')])}>+ Auswahl</Button>
          <Button onClick={() => setQuestions([...questions, blank('estimate')])}>+ Schätzfrage</Button>
          <Button onClick={() => setQuestions([...questions, blank('buzzer')])}>+ Buzzer</Button>
          <Button kind="quiet" onClick={() => setImporting(!importing)}>
            Von einer KI einfügen
          </Button>
        </div>
        {importing && (
          <>
            <Field label="1. Diesen Text einer KI geben">
              <textarea readOnly rows={7} value={PROMPT} onFocus={(e) => e.target.select()} />
            </Field>
            <Field label="2. Antwort hier einfügen">
              <textarea rows={5} value={json} onChange={(e) => setJson(e.target.value)} />
            </Field>
            <Button
              disabled={!json.trim()}
              onClick={() => {
                const match = json.match(/\[[\s\S]*\]/);
                let list: unknown;
                try {
                  list = JSON.parse(match?.[0] ?? json);
                } catch {
                  throw new Error('Das ist kein gültiges JSON');
                }
                const ok =
                  Array.isArray(list) &&
                  list.every((q) => ['choice', 'estimate', 'buzzer'].includes(q?.type));
                if (!ok) throw new Error('Das sind keine Quizfragen im erwarteten Format');
                setQuestions([...questions, ...(list as Question[])]);
                setJson('');
                setImporting(false);
              }}
            >
              Fragen übernehmen
            </Button>
          </>
        )}
        <Button
          kind="primary"
          type="submit"
          disabled={!title.trim() || questions.length === 0}
          onClick={async () => {
            const clean = questions.map((q) => {
              if (q.type !== 'choice') return q;
              // Empty options are dropped, the marked answer has to follow.
              const kept = q.options.map((o, k) => ({ o, k })).filter((x) => x.o.trim());
              return { ...q, options: kept.map((x) => x.o), answer: kept.findIndex((x) => x.k === q.answer) };
            });
            await act('save', { ...(quiz && { id: quiz.id }), title, questions: clean });
            onClose();
          }}
        >
          Speichern
        </Button>
      </form>
    </Modal>
  );
}
