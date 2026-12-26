import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { displayName } from '../../../shared/util.ts';
import { duration } from '../format.ts';
import { useSlice } from '../live.ts';
import { Agenda } from '../match.tsx';
import { Avatar, AvatarRow, cx, Empty, GameArt } from '../ui.tsx';

export function More() {
  const extensions = useSlice('extensions').filter((x) => x.enabled && x.pages.guest);
  const link = (href: string, icon: string, title: string, text: string) => (
    <Link key={href} href={href} className="more-link">
      <span>{icon}</span>
      <span>
        <b>{title}</b>
        <small>{text}</small>
      </span>
    </Link>
  );
  return (
    <>
      <h1>Mehr</h1>
      <nav className="more">
        {extensions.map((x) => link(`/x/${x.id}`, x.icon, x.name, x.callout ?? x.description))}
        {link('/program', '🗓️', 'Programm', 'Alles, was noch kommt')}
        {link('/shared-games', '🤝', 'Was können wir spielen?', 'Spiele, die ihr alle besitzt')}
        {link('/screen', '📽️', 'Beamer-Ansicht', 'Für den großen Bildschirm')}
        {link('/admin', '🔧', 'Turnierleitung', 'Nur mit Passwort')}
        <a href="/api/recap.html" target="_blank" rel="noreferrer" className="more-link">
          <span>📖</span>
          <span>
            <b>Rückblick</b>
            <small>Alles auf einer Seite, zum Speichern</small>
          </span>
        </a>
      </nav>
    </>
  );
}

export function Program() {
  return (
    <>
      <h1>Programm</h1>
      <Agenda />
    </>
  );
}

interface SharedGame {
  appId: number;
  name: string;
  owners: number[];
  minutes: number;
}

/** Compares the Steam libraries of the selected people. */
export function SharedGames() {
  const people = useSlice('people').filter((p) => p.steamId);
  const presence = useSlice('presence');
  const [picked, setPicked] = useState<number[] | null>(null);
  const [games, setGames] = useState<SharedGame[] | null>(null);
  const selected =
    picked ?? people.filter((p) => (presence[p.id]?.status ?? 'offline') !== 'offline').map((p) => p.id);
  const key = selected.join(',');
  useEffect(() => {
    let current = true;
    fetch(`/api/shared-games?people=${key}`)
      .then((r) => r.json())
      .then((g) => current && setGames(g))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [key]);
  return (
    <>
      <h1>Was können wir spielen?</h1>
      <p>Tippe an, wer mitspielt. Ausgewählt sind alle mit Steam-Profil, die gerade da sind.</p>
      <div className="pick-list">
        {people.map((p) => {
          const on = selected.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              className={cx('btn pick', on && 'on')}
              aria-pressed={on}
              onClick={() => setPicked(on ? selected.filter((x) => x !== p.id) : [...selected, p.id])}
            >
              <Avatar person={p} size={32} />
              <span>{displayName(p)}</span>
            </button>
          );
        })}
      </div>
      {people.length === 0 && <Empty>Noch hat niemand ein Steam-Profil hinterlegt.</Empty>}
      {people.length > 0 && games?.length === 0 && (
        <Empty>
          Keine gemeinsamen Spiele gefunden. Wähle mindestens zwei Leute, deren Spieldetails in Steam
          öffentlich sind.
        </Empty>
      )}
      <div className="shared-games">
        {games?.map((g) => (
          <div key={g.appId}>
            <GameArt appId={g.appId} name={g.name} />
            <span>
              <b>{g.name}</b>
              <small>
                {g.owners.length === selected.length
                  ? 'Haben alle'
                  : `${g.owners.length} von ${selected.length}`}
                , zusammen {duration(g.minutes * 60_000)} Erfahrung
              </small>
            </span>
            <AvatarRow ids={g.owners} size={26} max={5} />
          </div>
        ))}
      </div>
    </>
  );
}
