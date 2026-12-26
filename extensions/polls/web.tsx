import { Button, Check, cx, Empty, Field, Section, useExtension, useMyself, useSlice } from '@lanton/web';
import { useState } from 'react';
import type { PublicPoll } from './server.ts';
import './style.css';

const usePolls = () => useExtension<PublicPoll[], Record<string, number[]>>();

function Bars({ poll }: { poll: PublicPoll }) {
  const max = Math.max(1, ...poll.counts);
  return (
    <div className="poll-bars">
      {poll.options.map((o, i) => (
        <div key={o}>
          <span>{o}</span>
          <i style={{ width: `${(poll.counts[i]! / max) * 100}%` }} />
          <b>{poll.counts[i]}</b>
        </div>
      ))}
    </div>
  );
}

export function Guest() {
  const { state, mine, act } = usePolls();
  const me = useMyself();
  const list = state ?? [];
  return (
    <>
      <h1>Abstimmungen</h1>
      {!me && list.some((p) => p.open) && (
        <p>
          <a href="/join">Leg zuerst ein Profil an</a>, um mitzustimmen.
        </p>
      )}
      {list.map((p) => {
        const own = mine?.[p.id] ?? [];
        return (
          <Section
            key={p.id}
            title={p.question}
            aside={<span>{p.open ? `${p.voters} ${p.voters === 1 ? 'Stimme' : 'Stimmen'}` : 'Beendet'}</span>}
          >
            {p.open && (
              <div className="choices">
                {p.options.map((o, i) => {
                  const on = own.includes(i);
                  return (
                    <Button
                      key={o}
                      className={cx('choice', on && 'on')}
                      aria-pressed={on}
                      disabled={!me}
                      onClick={() =>
                        act('vote', {
                          id: p.id,
                          choice: on ? own.filter((x) => x !== i) : p.multiple ? [...own, i] : [i],
                        })
                      }
                    >
                      {o}
                    </Button>
                  );
                })}
              </div>
            )}
            {p.open && p.multiple && <small>Mehrere Antworten möglich</small>}
            {(own.length > 0 || !p.open) && <Bars poll={p} />}
          </Section>
        );
      })}
      {list.length === 0 && <Empty>Gerade gibt es nichts abzustimmen.</Empty>}
    </>
  );
}

export function Screen() {
  const { state } = usePolls();
  const poll = state?.find((p) => p.open) ?? state?.[0];
  if (!poll) return <h1>Keine Abstimmung</h1>;
  return (
    <div className="poll-screen">
      <h1>{poll.question}</h1>
      <Bars poll={poll} />
      <p>
        {poll.open
          ? `${poll.voters} haben abgestimmt. Stimm auf deinem Handy mit!`
          : 'Die Abstimmung ist beendet.'}
      </p>
    </div>
  );
}

export function Admin() {
  const { state, act } = usePolls();
  const games = useSlice('games');
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState('');
  const [multiple, setMultiple] = useState(false);
  const list = options
    .split('\n')
    .map((o) => o.trim())
    .filter(Boolean);
  return (
    <>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Frage">
          <input value={question} maxLength={120} onChange={(e) => setQuestion(e.target.value)} />
        </Field>
        <Field label="Antworten, eine pro Zeile">
          <textarea rows={5} value={options} onChange={(e) => setOptions(e.target.value)} />
        </Field>
        <Button
          small
          onClick={() => {
            setOptions(
              games
                .map((g) => g.name)
                .slice(0, 12)
                .join('\n'),
            );
            setQuestion(question || 'Was spielen wir als Nächstes?');
          }}
        >
          Alle Spiele einsetzen
        </Button>
        <Check label="Mehrere Antworten erlauben" checked={multiple} onChange={setMultiple} />
        <Button
          kind="primary"
          type="submit"
          disabled={!question.trim() || list.length < 2}
          onClick={async () => {
            await act('create', { question, options: list, multiple });
            setQuestion('');
            setOptions('');
          }}
        >
          Abstimmung starten
        </Button>
      </form>
      {state?.map((p) => (
        <Section
          key={p.id}
          title={p.question}
          aside={
            <span>
              <Button small onClick={() => act('toggle', { id: p.id })}>
                {p.open ? 'Beenden' : 'Wieder öffnen'}
              </Button>
              <Button
                small
                kind="quiet"
                confirm="Abstimmung löschen?"
                onClick={() => act('delete', { id: p.id })}
              >
                Löschen
              </Button>
            </span>
          }
        >
          <Bars poll={p} />
        </Section>
      ))}
    </>
  );
}
