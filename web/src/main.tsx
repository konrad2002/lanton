import './polyfill.ts';
import * as React from 'react';
import { lazy, StrictMode, Suspense, useEffect } from 'react';
import * as jsx from 'react/jsx-runtime';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/big-shoulders-display/wght.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css';
import './style.css';
import { Link, Route, Switch, useLocation } from 'wouter';
import { ACHIEVEMENTS } from '../../shared/types.ts';
import { displayName } from '../../shared/util.ts';
import { ExtensionView } from './extension.tsx';
import { connect, onLiveEvent, useConnection, useSlice } from './live.ts';
import { Home } from './pages/home.tsx';
import { Join } from './pages/join.tsx';
import { Matches, MatchPage } from './pages/matches.tsx';
import { More, Program, SharedGames } from './pages/more.tsx';
import { People, PersonPage } from './pages/people.tsx';
import { StatsPage } from './pages/stats.tsx';
import * as sdk from './sdk.tsx';
import { Avatar, cx, Empty, Toasts, toast, useMyself } from './ui.tsx';

const Admin = lazy(() => import('./admin/admin.tsx'));
const Screen = lazy(() => import('./screen/screen.tsx'));

declare global {
  interface Window {
    __host: { React: typeof React; jsx: typeof jsx; sdk: typeof sdk };
  }
}
/** Shared with extension bundles, see SHARED in server/extensions.ts. */
window.__host = { React, jsx, sdk };

const TABS = [
  { href: '/', icon: '🏠', label: 'Start' },
  { href: '/matches', icon: '⚔️', label: 'Versus' },
  { href: '/people', icon: '👥', label: 'Leute' },
  { href: '/stats', icon: '📊', label: 'Statistik' },
  { href: '/more', icon: '🧭', label: 'Mehr' },
];

function Shell() {
  const [path] = useLocation();
  const { status } = useConnection();
  const myself = useMyself();
  const people = useSlice('people');
  const section = path.startsWith('/match') ? '/matches' : path.startsWith('/person') ? '/people' : path;

  useEffect(() => {
    // Newer browsers return a promise here, which React would mistake for a cleanup function.
    window.scrollTo(0, 0);
  }, [path]);
  useEffect(
    () =>
      onLiveEvent((e) => {
        if (e.name === 'announcement') toast(`📢 ${e.text}`, 'info', 10_000);
        if (e.name === 'achievement') {
          const a = ACHIEVEMENTS.find((x) => x.key === e.key);
          const p = people.find((x) => x.id === e.personId);
          if (a && p) toast(`${a.icon} ${displayName(p)}: ${a.title}`);
        }
      }),
    [people],
  );

  return (
    <div className="shell">
      <nav className="tabbar">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} className={cx(section === t.href && 'on')}>
            <span>{t.icon}</span>
            {t.label}
          </Link>
        ))}
        {myself && (
          <Link href={`/person/${myself.id}`} className="self" aria-label="Mein Profil">
            <Avatar person={myself} size={34} />
          </Link>
        )}
      </nav>
      {status === 'lost' && <p className="lost">Verbindung unterbrochen, wird wiederhergestellt …</p>}
      <main>
        <Switch>
          <Route path="/">
            <Home />
          </Route>
          <Route path="/join">
            <Join />
          </Route>
          <Route path="/matches">
            <Matches />
          </Route>
          <Route path="/match/:id">{(p) => <MatchPage id={Number(p.id)} />}</Route>
          <Route path="/people">
            <People />
          </Route>
          <Route path="/person/:id">{(p) => <PersonPage id={Number(p.id)} />}</Route>
          <Route path="/stats">
            <StatsPage />
          </Route>
          <Route path="/more">
            <More />
          </Route>
          <Route path="/program">
            <Program />
          </Route>
          <Route path="/shared-games">
            <SharedGames />
          </Route>
          <Route path="/x/:id">{(p) => <ExtensionView id={p.id} part="Guest" />}</Route>
          <Route>
            <Empty>Diese Seite gibt es nicht.</Empty>
          </Route>
        </Switch>
      </main>
      <Toasts />
    </div>
  );
}

function Root() {
  const { ready, status } = useConnection();
  const { eventName } = useSlice('settings');
  useEffect(() => {
    document.title = eventName;
  }, [eventName]);
  if (!ready) {
    return (
      <div className="boot">{status === 'lost' ? 'Der Server antwortet nicht. Neuer Versuch …' : ''}</div>
    );
  }
  return (
    <Suspense fallback={<div className="boot" />}>
      <Switch>
        <Route path="/screen">
          <Screen />
        </Route>
        <Route path="/admin/*?">
          <Admin />
        </Route>
        <Route>
          <Shell />
        </Route>
      </Switch>
    </Suspense>
  );
}

connect();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
