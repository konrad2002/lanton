import { useState } from 'react';
import { Link, useRoute } from 'wouter';
import { act, reconnect, useConnection, useSlice } from '../live.ts';
import { Button, cx, Empty, Field, Toasts } from '../ui.tsx';
import { MatchesAdmin, NowAdmin } from './matches.tsx';
import { PeopleAdmin } from './people.tsx';
import {
  ExtensionsAdmin,
  GamesAdmin,
  ProgramAdmin,
  ScreenAdmin,
  SettingsAdmin,
  TeamsAdmin,
} from './rest.tsx';

const PAGES = [
  { id: '', icon: '🎬', label: 'Jetzt', view: NowAdmin },
  { id: 'matches', icon: '⚔️', label: 'Matches', view: MatchesAdmin },
  { id: 'people', icon: '👥', label: 'Leute', view: PeopleAdmin },
  { id: 'teams', icon: '🏆', label: 'Teams & Punkte', view: TeamsAdmin },
  { id: 'program', icon: '🗓️', label: 'Programm & Ansagen', view: ProgramAdmin },
  { id: 'games', icon: '🎮', label: 'Spiele', view: GamesAdmin },
  { id: 'screen', icon: '📽️', label: 'Beamer', view: ScreenAdmin },
  { id: 'extensions', icon: '🧩', label: 'Erweiterungen', view: ExtensionsAdmin },
  { id: 'settings', icon: '⚙️', label: 'Einstellungen', view: SettingsAdmin },
];

function Login() {
  const [password, setPassword] = useState('');
  return (
    <main className="narrow">
      <h1>Turnierleitung</h1>
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Passwort">
          <input
            type="password"
            value={password}
            autoFocus
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button
          kind="primary"
          type="submit"
          disabled={!password}
          onClick={async () => {
            await act('admin.login', { password });
            reconnect();
          }}
        >
          Anmelden
        </Button>
      </form>
      <Link href="/">Zurück zur Übersicht</Link>
      <Toasts />
    </main>
  );
}

export default function Admin() {
  const { admin, status } = useConnection();
  const [, params] = useRoute('/admin/*?');
  const path = params?.['*'] ?? '';
  const state = useSlice('admin');
  const [page = '', detail] = path.split('/');
  if (!admin) return <Login />;
  if (!state) return null;
  const current = PAGES.find((p) => p.id === page);
  const View = current?.view as React.ComponentType<{ detail?: string | undefined }> | undefined;
  return (
    <div className="admin">
      <nav>
        {PAGES.map((p) => (
          <Link key={p.id} href={`/admin${p.id && `/${p.id}`}`} className={cx(p === current && 'on')}>
            <span>{p.icon}</span>
            {p.label}
          </Link>
        ))}
        <Link href="/">
          <span>←</span>Gästeansicht
        </Link>
      </nav>
      {status === 'lost' && <p className="lost">Verbindung unterbrochen, wird wiederhergestellt …</p>}
      <main>{View ? <View detail={detail} /> : <Empty>Diese Seite gibt es nicht.</Empty>}</main>
      <Toasts />
    </div>
  );
}
