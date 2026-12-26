# Running it at an event

## Before

- Connect the server with a cable. Wi-Fi with 20 phones around it is a gamble.
- Everybody must be in the same network as the server. Guest Wi-Fi often separates devices from each other.
- Pin the version in `.env` (`VERSION=1.0.0`) and do not update during the event without need.
- Set name and dates under _Einstellungen_. The dates decide which days guests can choose.
- Enter your matches, also vague ones as _Idee_.
- Ask guests to make _My profile_ and _Game details_ public in the Steam privacy settings.

## Projector

Open `/screen` on the projector computer, click _Ton an_ and _Vollbild_. Browsers only allow sound after a click.
The admin decides under _Beamer_ which scenes are shown. A match that is called up takes over by itself.

## Who is here?

| Sign                | Meaning                                                   |
| ------------------- | --------------------------------------------------------- |
| filled dot, _aktiv_ | has the page open, or is playing                          |
| ring, _im Haus_     | the phone or laptop is in the network, or Steam is online |
| grey, _nicht da_    | nothing for six minutes                                   |

A device is linked when its owner opens the page once. The server then recognises it by its hardware address, which
it reads from the neighbour table of Linux. That needs `network_mode: host`. Every 20 seconds it sends a tiny packet to
known devices, and every three minutes to all addresses in its own /24 range. Switch this off under
_Einstellungen_ if you do not want it.

Phones that use a private address keep it as long as they stay in the same network.

## Versus or fun?

Only matches give points. If somebody plays a game in Steam while they are in a running match of the same game, that
time counts as versus. Everything else counts as fun.

For games that Steam does not know, people tap _Ich spiele …_ on the start page.

## Backups

Every 15 minutes the database is copied to `data/backups` if something changed. The newest 60 are kept. Photos are in
`data/photos`. To restore:

```sh
docker compose stop
sudo cp data/backups/20261229-201500.db data/lanton.db
sudo rm -f data/lanton.db-wal data/lanton.db-shm
sudo chown 1000:1000 data/lanton.db
docker compose start
```

## Update

```sh
sh update.sh 1.1.0
```

This saves the data, starts the new version and goes back by itself if it does not become healthy.

## Security

The tool is made for a trusted local network. Do not put it on the open internet. It uses plain http, so the admin
password can be read by somebody who listens in the same network. Use a password that you use nowhere else.

Guests can only take over a profile that has no device yet, or with its six-digit code.

## Afterwards

_Mehr_, _Rückblick_ gives you the whole event as one file. _Einstellungen_ has an export as JSON. For the next event,
start with an empty `data` folder.

## Forgotten password

```sh
docker compose stop
docker compose run --rm lanton node -e "
  const { DatabaseSync } = require('node:sqlite');
  new DatabaseSync('/data/lanton.db').exec(\"DELETE FROM kv WHERE key='admin'\")"
docker compose up -d
```

Then `ADMIN_PASSWORD` from `.env` is used again, or a new random one appears in the log.
