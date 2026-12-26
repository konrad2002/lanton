# Writing an extension

An extension is a folder. The server finds it at the next start.

```
my-idea/
  extension.json   what it is called and which pages it has
  server.ts        optional: rules, state, actions
  web.tsx          optional: exports Guest, Screen and Admin components
```

Put it into `extensions/` in this repository, or into `data/extensions/` of an installation. The second way needs
no build: the server compiles the page at start. Restart afterwards with `docker compose restart`.

> **Extensions are trusted code.** They run inside the server process and can do anything the server can.
> Only install extensions you have read.

Start with a working example:

```sh
npm run create-extension -- my-idea "My idea"
npm run demo
```

## extension.json

| Field                         | Meaning                                                                                            |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `id`                          | lower case letters, digits, dashes. Part of addresses and storage, never change it later           |
| `name`, `description`, `icon` | shown to people. `icon` is an emoji                                                                |
| `enabledByDefault`            | whether it is on before the admin decides                                                          |
| `pages`                       | `guest` (page `/x/<id>`), `screen` (projector scene), `admin`                                      |
| `settings`                    | list of `{ key, label, type, default, options? }`, type is `number`, `boolean`, `text` or `select` |

## server.ts

The default export receives a context. All of it is described in
[`shared/extension-api.ts`](../shared/extension-api.ts).

```ts
import type { ExtensionContext } from '@lanton/server';

export default function setup(ctx: ExtensionContext) {
  const { z } = ctx;
  const votes = ctx.storage.get<Record<string, string>>('votes', {});

  ctx.action(
    'vote',
    { role: 'guest', input: z.object({ snack: z.string().max(40) }) },
    (input, { person }) => {
      votes[person!.id] = input.snack;
      ctx.storage.set('votes', votes);
      ctx.publish({ total: Object.keys(votes).length });
    },
  );
  ctx.publish({ total: Object.keys(votes).length });
}
```

Rules that matter:

- **State goes out, actions come in.** `publish` sends the whole public state to every page. Pages change it only
  through actions.
- **Everything in `publish` is visible to everybody**, also to people who look at the network traffic. Answers and
  secrets belong into `publishAdmin` or `publishTo(personId, …)`.
- **Reject input with `throw new Error('…')`.** The person sees the text. Other kinds of errors count as a crash.
  After five crashes within a minute the extension is switched off.
- **Use `ctx.setTimeout` and `ctx.setInterval`**, so timers end when the extension is switched off.
- **Store what must survive a restart**, and pick it up again in setup.
- Only _types_ can be imported from `@lanton/server`. Use `ctx.z` instead of importing zod.
- Points for the team score come only from `finishMatch` and `adjustPoints`. Games for fun should not use them.

## web.tsx

Import React as usual and everything else from `@lanton/web`
([`web/src/sdk.tsx`](../web/src/sdk.tsx)): hooks such as `useSlice('people')`, `useMyself()` and
components such as `Button` and `Avatar`.

`useExtension<Public, Personal, Admin>()` returns `state`, `mine`, `admin`, `settings` and `act(name, input)`.
`Button` handles waiting and errors by itself when `onClick` returns the promise of `act`.

A `style.css` imported in `web.tsx` is loaded along with it. Prefix your class names, for example `my-idea-…`.
On the projector, use sizes in `calc(var(--u) * n)`. `--u` is one hundredth of the screen width.

Pages run over plain http in the local network. Browsers block some features there, among them the clipboard,
camera streams, notifications and `crypto.randomUUID`. File inputs that open the camera do work.
