# Notes for coding agents

Self-hosted companion for LAN parties. German user interface, English code and docs.

## Commands

```sh
npm run demo        # server and web app with invented data on :3000, admin password "admin"
npm run dev         # the same with an empty database in data/dev
npm test            # rules, API and live updates, needs no browser
npm run build && npm run test:e2e
npm run lint && npm run typecheck
```

## Layout

- `shared/types.ts`: all data that travels between server and pages
- `server/app.ts`: puts everything together. `actions.ts` is the complete write API, `store.ts` the database access
- `server/scoring.ts`, `stats.ts`, `achievements.ts`: pure functions
- `server/hub.ts`: pushes _slices_ of state to pages. After a change call `hub.touch()`, the rest is automatic
- `web/src`: `pages/` for guests, `screen/` for the projector, `admin/`
- `extensions/`: see `docs/extensions.md`

## Rules

- Node runs the TypeScript files directly. So: import with `.ts`, no enums, no parameter properties.
- Core or extension? If the event works without it, it is an extension.
- Only matches and adjustments give team points. Steam activity never does. The score is always calculated, never stored.
- Database changes: append to `MIGRATIONS` in `server/db.ts`, never edit an old entry.
- Never send secrets in a public slice. `admin` and `me` are the private ones.
- The Steam key is part of request addresses. Never log an address or put it in an error.
- Everything must work without internet and over plain http. No CDN, and no browser features that need https.
- Text for people: German, "du", short.
- Every change of behaviour gets a test.
