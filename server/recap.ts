import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACHIEVEMENTS } from '../shared/types.ts';
import { displayName, formatLabel, HOUR } from '../shared/util.ts';
import type { App } from './app.ts';
import { computeScore } from './scoring.ts';

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hours = (ms: number) => `${(ms / HOUR).toLocaleString('de-DE', { maximumFractionDigits: 1 })} h`;
const pts = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 });

/** The whole event as one file without any outside references, to keep or send around afterwards. */
export function renderRecap(app: App): string {
  const { store } = app;
  const settings = store.settings();
  const teams = store.teams();
  const people = store.people();
  const matches = store.matches().filter((m) => m.state === 'done');
  const score = computeScore(teams, matches, store.adjustments());
  const stats = app.stats();
  const achievements = store.achievements();
  const person = new Map(people.map((p) => [p.id, p]));
  const team = new Map(teams.map((t) => [t.id, t]));

  const photo = (url: string | null) => {
    const name = url?.split('/').pop();
    if (!name) return '';
    try {
      const type = name.endsWith('.jpg') ? 'jpeg' : name.split('.').pop();
      return `<img alt="" src="data:image/${type};base64,${readFileSync(join(app.files.photos, name)).toString('base64')}">`;
    } catch {
      return '';
    }
  };

  const cards = stats.people
    .map((s) => ({ s, p: person.get(s.personId)! }))
    .sort((a, b) => b.s.pointsWon - a.s.pointsWon || b.s.funMs - a.s.funMs)
    .map(({ s, p }) => {
      const badges = achievements
        .filter((a) => a.personId === p.id)
        .map((a) => ACHIEVEMENTS.find((d) => d.key === a.key))
        .map((d) => (d ? `<span title="${esc(d.text)}">${d.icon} ${esc(d.title)}</span>` : ''))
        .join('');
      return `<article style="--c:${team.get(p.teamId ?? 0)?.color ?? '#777'}">${photo(p.photo)}
<h3>${esc(displayName(p))}</h3>
<p>${s.matches} Matches, ${s.wins} Siege${s.mvps ? `, ${s.mvps}× MVP` : ''}<br>${hours(s.funMs + s.versusMs)} gespielt${s.topGame ? `, am meisten ${esc(s.topGame)}` : ''}</p>
<div class="b">${badges}</div></article>`;
    })
    .join('\n');

  const rows = matches
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0))
    .map((m) => {
      const side = (id: number) =>
        m.players
          .filter((p) => p.teamId === id)
          .map((p) => esc(person.get(p.personId) ? displayName(person.get(p.personId)!) : '?'))
          .join(', ');
      return `<tr><td>${new Date(m.finishedAt ?? 0).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</td>
<td><b>${esc(m.title)}</b><br><small>${formatLabel(m)}</small></td>
${teams.map((t) => `<td><b>${pts(m.scores[t.id] ?? 0)}</b><br><small>${side(t.id)}</small></td>`).join('')}
<td>${m.winnerTeamId ? esc(team.get(m.winnerTeamId)?.name ?? '') : 'Unentschieden'}</td></tr>`;
    })
    .join('\n');

  return `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(settings.eventName)}: Rückblick</title><style>
body{font:16px/1.5 system-ui,sans-serif;background:#14161a;color:#f3f0e8;margin:0 auto;max-width:1000px;padding:32px 20px}
h1{font-size:44px;line-height:1.05;margin:0 0 8px}h2{margin:48px 0 16px}small,p{color:#b3b0a8}
.t{display:flex;gap:12px;flex-wrap:wrap}.t div{flex:1;min-width:200px;padding:20px;background:var(--c);color:#fff;border-radius:6px;text-shadow:0 1px 3px #0008}
.t b{display:block;font-size:56px;line-height:1}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
article{background:#1e2126;border-top:4px solid var(--c);padding:16px;border-radius:6px}article img{width:72px;height:72px;object-fit:cover;border-radius:50%}
h3{margin:8px 0}.b span{display:inline-block;background:#2b2f36;border-radius:4px;padding:2px 8px;margin:2px;font-size:13px}
.s{overflow-x:auto}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;padding:8px;border-top:1px solid #333}
</style><h1>${esc(settings.eventName)}</h1><p>${esc([settings.tagline, settings.location].filter(Boolean).join(', '))}</p>
<div class="t">${teams.map((t) => `<div style="--c:${t.color}">${esc(t.name)}<b>${pts(score.totals[t.id] ?? 0)}</b></div>`).join('')}</div>
<h2>Alle dabei</h2><div class="g">${cards}</div>
<h2>Matches</h2><div class="s"><table><tr><th>Zeit</th><th>Match</th>${teams.map((t) => `<th>${esc(t.name)}</th>`).join('')}<th>Sieger</th></tr>${rows}</table></div>
<h2>Spielzeit</h2><p>Zum Spaß ${hours(stats.totalFunMs)}, im Versus ${hours(stats.totalVersusMs)}</p>
<div class="s"><table><tr><th>Spiel</th><th>Zeit</th><th>Spieler</th></tr>${stats.games
    .slice(0, 20)
    .map(
      (g) => `<tr><td>${esc(g.name)}</td><td>${hours(g.funMs + g.versusMs)}</td><td>${g.players}</td></tr>`,
    )
    .join('')}</table></div></html>`;
}
