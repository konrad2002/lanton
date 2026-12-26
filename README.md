# LANton

A companion for LAN parties that you host yourself. It shows who is here, what everybody is playing, and which of the
two teams is ahead. Guests use their phone, the projector has its own view, and everything updates live.

The user interface is in German.

![Projector view with the score of both teams](docs/images/screen-score.png)

<p>
  <img src="docs/images/home.png" width="24%" alt="Start page on a phone">
  <img src="docs/images/matches.png" width="24%" alt="List of matches">
  <img src="docs/images/person.png" width="24%" alt="Profile with statistics">
  <img src="docs/images/admin-phone.png" width="24%" alt="Admin area on a phone">
</p>

All people and results in the pictures are invented.

## What it does

- **Versus.** Two teams play matches against each other: 1 against 1, 2 against 2, any size or everybody. Computer
  games, board games or table tennis. Plan matches ahead or start one on the spot. Every match has its own point value.
- **Projector.** Changes scenes by itself: score, next matches, who plays what, statistics. A match that is called up
  takes over, and the winner gets confetti.
- **People.** Guests create their own profile with photo, team, days and Steam profile. The admin can change
  everything later.
- **Who is here.** Recognises phones and laptops in the network, once their owner has opened the page.
- **Steam.** Shows what everybody plays. Time in a versus match and time for fun are counted separately, and playing
  for fun never gives points.
- **Statistics.** Score over time, hours per game, records, achievements, and a review page to keep after the event.
- **Extensions.** Each can be switched on or off:

| Extension    | What it is                                                                         |
| ------------ | ---------------------------------------------------------------------------------- |
| Quiz         | Choice, estimate and buzzer questions, on phones and projector. Can decide a match |
| Tippspiel    | Guess the winners of matches                                                       |
| Abstimmungen | Quick polls                                                                        |
| Turnier      | Knockout tournaments for fun                                                       |
| Glücksrad    | Draws people, games or anything else                                               |

You can [write your own](docs/extensions.md). `AGENTS.md` and a generator help if you do that with a coding agent.

## Install

You need a computer with Docker that stays on, for example a Raspberry Pi 4 or 5. Linux is needed to recognise devices.

```sh
mkdir lanton && cd lanton
base=https://github.com/konrad2002/lanton/releases/latest/download
curl -fLO $base/compose.yaml
curl -fLO $base/update.sh
mkdir data && sudo chown 1000:1000 data
echo "VERSION=latest" > .env
docker compose up -d
docker compose logs      # shows the admin password, only once
```

Then open `http://<address of the computer>/`. The admin area is at `/admin`, the projector at `/screen`.

[`.env.example`](.env.example) lists the settings: port, time zone, your own admin password and Steam key.
Read [Running it at an event](docs/operation.md) before the party. It covers the network, backups and updates.

**Only run it in a network you trust.** It uses plain http and is not made for the open internet.

## Steam

Get a free key at [steamcommunity.com/dev/apikey](https://steamcommunity.com/dev/apikey) and enter it in the admin
area or in `.env`. Without a key everything else still works. Guests have to make _My profile_ and _Game details_
public in their Steam privacy settings.

## Development

Needs Node.js 24.

```sh
npm ci
npm run demo     # http://localhost:3000 with invented data, admin password "admin"
npm test
```

The server is TypeScript that Node runs directly (Fastify, WebSocket, SQLite). The pages use React and Vite.
[`AGENTS.md`](AGENTS.md) describes the layout and the rules of the code.

## License

[MIT](LICENSE). Not affiliated with Valve or Steam.
