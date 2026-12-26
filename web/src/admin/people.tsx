import { useState } from 'react';
import type { Person } from '../../../shared/types.ts';
import { displayName } from '../../../shared/util.ts';
import { relative } from '../format.ts';
import { act, useSlice } from '../live.ts';
import { emptyProfile, ProfileFields } from '../profile-form.tsx';
import { Avatar, Button, Empty, Field, Modal, PRESENCE_LABEL, Section, teamVars, useNow } from '../ui.tsx';

export function PeopleAdmin() {
  const people = useSlice('people');
  const teams = useSlice('teams');
  const presence = useSlice('presence');
  const admin = useSlice('admin')!;
  const [edit, setEdit] = useState<Person | 'new' | null>(null);
  const hidden = people.filter((p) => admin.steam.hidden.includes(p.id));
  return (
    <>
      <h1>Leute</h1>
      <div className="actions">
        <Button kind="primary" onClick={() => setEdit('new')}>
          Person anlegen
        </Button>
        <Button
          disabled={people.every((p) => p.teamId)}
          onClick={() => act('team.shuffle', { all: false })}
          done="Verteilt"
        >
          Teamlose zufällig verteilen
        </Button>
        <Button
          kind="quiet"
          confirm="Wirklich alle Teams neu auslosen?"
          onClick={() => act('team.shuffle', { all: true })}
        >
          Alle neu auslosen
        </Button>
      </div>
      {hidden.length > 0 && (
        <p className="note">
          Bei {hidden.map(displayName).join(', ')} sind die Spieldetails in Steam nicht öffentlich. Umstellen
          unter Steam, Profil bearbeiten, Privatsphäre.
        </p>
      )}
      <div className="table-list">
        {people.map((p) => (
          <div key={p.id}>
            <Avatar person={p} size={44} presence />
            <span className="who">
              <b>{displayName(p)}</b>
              <small>
                {[
                  p.nickname && p.name,
                  PRESENCE_LABEL[presence[p.id]?.status ?? 'offline'],
                  p.steamId ? 'Steam' : 'kein Steam',
                ]
                  .filter(Boolean)
                  .join(', ')}
              </small>
            </span>
            <select
              aria-label={`Team von ${displayName(p)}`}
              value={p.teamId ?? ''}
              style={teamVars(teams.find((t) => t.id === p.teamId))}
              onChange={(e) =>
                void act('person.save', {
                  id: p.id,
                  name: p.name,
                  nickname: p.nickname,
                  steam: p.steamId ?? '',
                  days: p.days,
                  teamId: e.target.value ? Number(e.target.value) : null,
                })
              }
            >
              <option value="">Kein Team</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <Button small onClick={() => setEdit(p)}>
              Bearbeiten
            </Button>
          </div>
        ))}
        {people.length === 0 && (
          <Empty>Noch niemand da. Gäste können sich über den QR-Code selbst anlegen.</Empty>
        )}
      </div>
      <UnknownDevices />
      {edit && <PersonForm person={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function PersonForm({ person, onClose }: { person: Person | undefined; onClose: () => void }) {
  const [form, setForm] = useState(() => emptyProfile(person));
  const admin = useSlice('admin')!;
  const now = useNow(30_000);
  const devices = person ? admin.devices.filter((d) => d.personId === person.id) : [];
  return (
    <Modal title={person ? displayName(person) : 'Person anlegen'} onClose={onClose}>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <ProfileFields value={form} onChange={setForm} current={person} />
        <div className="actions">
          <Button
            kind="primary"
            type="submit"
            disabled={!form.name.trim()}
            onClick={async () => {
              await act('person.save', { ...(person && { id: person.id }), ...form });
              onClose();
            }}
          >
            Speichern
          </Button>
          {person && (
            <Button
              kind="danger"
              confirm={`${displayName(person)} wirklich löschen? Auch Spielzeiten und Aufstellungen gehen verloren.`}
              onClick={async () => {
                await act('person.delete', { id: person.id });
                onClose();
              }}
            >
              Löschen
            </Button>
          )}
        </div>
      </form>
      {person && (
        <>
          <Section title="Anwesenheit">
            <div className="choices">
              {(
                [
                  [null, 'Automatisch'],
                  ['here', 'Ist da'],
                  ['gone', 'Ist weg'],
                ] as const
              ).map(([value, label]) => {
                const on = (admin.presenceOverride[person.id] ?? null) === value;
                return (
                  <Button
                    key={label}
                    className={on ? 'choice on' : 'choice'}
                    aria-pressed={on}
                    onClick={() => act('person.override', { id: person.id, value })}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </Section>
          <Section title="Geräte">
            <p>
              Code zum Verbinden: <b className="num">{admin.linkCodes[person.id]}</b>
            </p>
            <ul className="list">
              {devices.map((d) => (
                <li key={d.id}>
                  <b>{d.label}</b>{' '}
                  {d.online ? 'online' : d.lastSeen ? relative(d.lastSeen, now) : 'noch nie gesehen'}
                  <small>{[d.ip, d.mac].filter(Boolean).join(', ') || 'Adresse unbekannt'}</small>
                  <Button
                    small
                    kind="quiet"
                    confirm="Gerät entfernen?"
                    onClick={() => act('device.delete', { id: d.id })}
                  >
                    Entfernen
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              small
              confirm="Alle Geräte abmelden und einen neuen Code erzeugen?"
              onClick={() => act('person.newCode', { id: person.id })}
            >
              Alle abmelden, neuer Code
            </Button>
          </Section>
        </>
      )}
    </Modal>
  );
}

function UnknownDevices() {
  const { unknownDevices } = useSlice('admin')!;
  const people = useSlice('people');
  const [open, setOpen] = useState(false);
  return (
    <Section
      title="Unbekannte Geräte im Netz"
      aside={
        <Button small kind="quiet" onClick={() => setOpen(!open)}>
          {open ? 'Ausblenden' : `${unknownDevices.length} anzeigen`}
        </Button>
      }
    >
      {open && (
        <>
          <p>
            Normalerweise verbinden sich Geräte von selbst, sobald jemand die Seite öffnet. Hier geht es von
            Hand, etwa für einen Laptop, auf dem nur gespielt wird.
          </p>
          <div className="table-list">
            {unknownDevices.map((d) => (
              <div key={d.mac}>
                <span className="who">
                  <b className="num">{d.ip}</b>
                  <small>{d.mac}</small>
                </span>
                <select
                  aria-label={`Person zu ${d.ip}`}
                  value=""
                  onChange={(e) =>
                    void act('device.assign', { mac: d.mac, personId: Number(e.target.value) })
                  }
                >
                  <option value="">Gehört zu …</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {displayName(p)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <ManualDevice />
        </>
      )}
    </Section>
  );
}

function ManualDevice() {
  const people = useSlice('people');
  const [mac, setMac] = useState('');
  const [person, setPerson] = useState('');
  return (
    <form className="inline" onSubmit={(e) => e.preventDefault()}>
      <Field label="MAC-Adresse">
        <input value={mac} placeholder="aa:bb:cc:dd:ee:ff" onChange={(e) => setMac(e.target.value)} />
      </Field>
      <Field label="Person">
        <select value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Auswählen</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {displayName(p)}
            </option>
          ))}
        </select>
      </Field>
      <Button
        disabled={!mac || !person}
        onClick={async () => {
          await act('device.assign', { mac, personId: Number(person) });
          setMac('');
        }}
      >
        Zuordnen
      </Button>
    </form>
  );
}
