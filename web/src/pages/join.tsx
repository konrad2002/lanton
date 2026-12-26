import { useState } from 'react';
import { Redirect } from 'wouter';
import { displayName } from '../../../shared/util.ts';
import { act, reconnect, useConnection, useSlice } from '../live.ts';
import { emptyProfile, ProfileFields } from '../profile-form.tsx';
import { Avatar, Button, cx, Empty, Field } from '../ui.tsx';

export function Join() {
  const me = useSlice('me');
  const settings = useSlice('settings');
  const people = useSlice('people');
  const { ready } = useConnection();
  const [tab, setTab] = useState<'new' | 'known'>(settings.guestCanCreate ? 'new' : 'known');
  const [form, setForm] = useState(() => emptyProfile());
  const [code, setCode] = useState('');
  if (!ready) return null;
  if (me) return <Redirect to="/" />;

  return (
    <div className="narrow">
      <h1>Dein Profil</h1>
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'new'} onClick={() => setTab('new')}>
          Ich bin neu
        </button>
        <button type="button" role="tab" aria-selected={tab === 'known'} onClick={() => setTab('known')}>
          Ich stehe schon drin
        </button>
      </div>
      {tab === 'new' &&
        (settings.guestCanCreate ? (
          <form className="form" onSubmit={(e) => e.preventDefault()}>
            <ProfileFields value={form} onChange={setForm} teamChoice={settings.guestCanPickTeam} />
            {!settings.guestCanEditOwn && (
              <p className="note">Schau noch mal drüber: Später ändert dein Profil nur die Turnierleitung.</p>
            )}
            <Button
              kind="primary"
              type="submit"
              disabled={!form.name.trim()}
              done="Willkommen!"
              onClick={async () => {
                await act('person.create', { ...form, photo: form.photo ?? null });
                reconnect();
              }}
            >
              Profil anlegen
            </Button>
          </form>
        ) : (
          <Empty>Neue Profile legt gerade nur die Turnierleitung an.</Empty>
        ))}
      {tab === 'known' && (
        <>
          <form className="form" onSubmit={(e) => e.preventDefault()}>
            <Field
              label="Code von deinem anderen Gerät"
              hint="Du findest ihn dort unter „Leute“ in deinem Profil. Die Turnierleitung kennt ihn auch."
            >
              <input
                value={code}
                inputMode="numeric"
                maxLength={8}
                autoComplete="off"
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <Button
              kind="primary"
              type="submit"
              disabled={code.trim().length < 6}
              onClick={async () => {
                await act('person.claim', { code });
                reconnect();
              }}
            >
              Gerät verbinden
            </Button>
          </form>
          <h2>Oder tippe auf deinen Namen</h2>
          <p>Das klappt, solange noch kein anderes Gerät mit dem Profil verbunden ist.</p>
          <div className="pick-list">
            {people.map((p) => (
              <Button
                key={p.id}
                className={cx('pick')}
                confirm={`Bist du ${displayName(p)}?`}
                onClick={async () => {
                  await act('person.claim', { personId: p.id });
                  reconnect();
                }}
              >
                <Avatar person={p} size={36} />
                <span>{displayName(p)}</span>
              </Button>
            ))}
          </div>
          {people.length === 0 && <Empty>Es steht noch niemand drin.</Empty>}
        </>
      )}
    </div>
  );
}
