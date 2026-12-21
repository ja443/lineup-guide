# Lineup Guide

A retro, 2017-satellite-style grid TV guide for your own channels, with a twist: select a
channel's logo and you get an **On Demand** page of the movies and series from your
Jellyfin library that belong to that channel.

- Live channels and listings come from an **M3U** playlist and **XMLTV** guide (built for
  [Dispatcharr](https://github.com/Dispatcharr/Dispatcharr) fed by ErsatzTV, but any M3U + XMLTV works).
- Library, posters and playback come from **Jellyfin**. Plex support is planned.
- Runs as one small Docker container next to your media server; open it in any browser.
  Arrow keys / a remote's D-pad drive everything.

## Run it

```sh
docker compose up -d --build
```

Edit the environment in `docker-compose.yml` first:

| Setting | What it is |
| --- | --- |
| `M3U_URL` | Dispatcharr's M3U output URL |
| `XMLTV_URL` | Dispatcharr's EPG output URL |
| `JELLYFIN_URL` | e.g. `http://jellyfin:8096` |
| `JELLYFIN_API_KEY` | Jellyfin Dashboard → API Keys |
| `JELLYFIN_USER_ID` | optional; defaults to the first admin |
| `REFRESH_MINUTES` | how often to reload guide and library (default 30) |

Then open `http://<host>:8787`.

## Try it without a server

```sh
npm install
npm run demo   # fake Dispatcharr + Jellyfin with made-up channels, app on http://localhost:5173
```

## How a channel's On Demand page is filled

Neither Jellyfin nor Plex knows which channel a title "airs on", so the app works it out:

1. **Network/studio** — series whose studio matches the channel name (`AMC HD East` → `AMC`).
2. **Guide listings** — titles in the channel's XMLTV schedule that match a library title
   (movies also match on year when the guide has one). With ErsatzTV channels this catches
   nearly everything, since the channels are built from your library.
3. **Manual tags** — tag any item `channel:<channel name>` in Jellyfin to pin it to a channel.

Titles airing soon come first and get an "On tonight 9:00p" ribbon.

## Keys

| Screen | Keys |
| --- | --- |
| Guide | Arrows move · Left past the first show selects the logo · Enter on a logo opens On Demand · Enter on a show watches it |
| On Demand | Arrows move · Left from the first poster goes to the menu · Enter plays a movie or opens episodes · Esc/Backspace goes back |

## Develop

```sh
npm install
M3U_URL=... XMLTV_URL=... JELLYFIN_URL=... JELLYFIN_API_KEY=... npm run dev
npm test
```

The server (`server/`) parses M3U and XMLTV, matches channels to the library and proxies
live streams and Jellyfin images/video so the browser never sees your API key. Only
`/Items/*` and `/Videos/*` Jellyfin paths are passed through.
