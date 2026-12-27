# Lineup Guide

A retro, 2017-satellite-style grid TV guide for your own channels, with a twist: select a
channel's logo and you get an **On Demand** page of the movies and series from your
Jellyfin library that belong to that channel.

- Live channels and listings come from an **M3U** playlist and **XMLTV** guide (built for
  [Dispatcharr](https://github.com/Dispatcharr/Dispatcharr) fed by ErsatzTV, but any M3U + XMLTV works).
- [Antennarr](https://github.com/fxPPC/Antennarr) can be a second channel list, with a switch between the two in the guide.
- Library, posters and playback come from **Jellyfin**. Plex support is planned.
- Runs as one small Docker container next to your media server; open it in any browser.
  Arrow keys / a remote's D-pad drive everything.

## Run it

GitHub builds the image (`ghcr.io/ja443/lineup-guide`, amd64 and arm64) on every push to
`main`. On your server you only need `docker-compose.yml`:

```sh
# once, because the image is private: a token with read:packages as the password
docker login ghcr.io -u <github-username>
docker compose pull && docker compose up -d
```

Edit the environment in `docker-compose.yml` first:

| Setting | What it is |
| --- | --- |
| `M3U_URL` | Dispatcharr's M3U output URL |
| `XMLTV_URL` | Dispatcharr's EPG output URL |
| `DISPATCHARR_ON_DEMAND` | `"true"` (default) or `"false"`: whether Dispatcharr channels have On Demand pages |
| `ANTENNARR_URL` | optional; an Antennarr tuner's address, e.g. `http://192.168.1.10:39193` |
| `ANTENNARR_ON_DEMAND` | `"true"` (default) or `"false"`: the same for Antennarr channels |
| `JELLYFIN_URL` | e.g. `http://jellyfin:8096` |
| `JELLYFIN_API_KEY` | Jellyfin Dashboard → API Keys |
| `JELLYFIN_USER_ID` | optional; defaults to the first admin |
| `REFRESH_MINUTES` | how often to reload guide and library (default 30) |

Then open `http://<host>:8787`.

### Two channel lists

Set `ANTENNARR_URL` and the guide gets a Dispatcharr / Antennarr switch. Each list remembers its own last channel.
Copy the address from **Connect to Jellyfin** in Antennarr; pasting the whole `/playlist.m3u` or `/guide.xml` link works too.
The container has to be able to reach it: Antennarr's Compose setup only listens on `127.0.0.1` until you set
`ANTENNARR_BIND` to the server's LAN address. Listings need **Maintain XMLTV guides** on in Antennarr; without it the
channels still show and play. One Antennarr tuner is supported.

With On Demand off for a list, selecting a channel's logo plays the channel. Search still covers the whole library.

If a list stays empty, `http://<host>:8787/api/status` shows how many channels each one has and the last error.

## Fire TV

There is a sideloadable app in [`firetv/`](firetv/README.md) that shows this guide on a Fire TV and
plays video natively.

## Roku

There is a sideloadable app in [`roku/`](roku/README.md), written for Roku because it has no web view.

## Try it without a server

```sh
npm install
npm run demo   # fake Dispatcharr, Antennarr + Jellyfin with made-up channels, app on http://localhost:5173
```

## How a channel's On Demand page is filled

Neither Jellyfin nor Plex knows which channel a title "airs on", so the app works it out:

1. **Network/studio** — series whose studio matches the channel name (`AMC HD East` → `AMC`).
2. **Guide listings** — titles in the channel's XMLTV schedule that match a library title
   (movies also match on year when the guide has one). With ErsatzTV channels this catches
   nearly everything, since the channels are built from your library.
3. **Jellyfin collections** — everything in a collection named after the channel (`AMC` or `AMC Collection`),
   or in a collection tagged `channel:<channel name>`, airing or not.
4. **Manual tags** — tag any item `channel:<channel name>` in Jellyfin to pin it to a channel.

The Search tab covers the whole library, whether or not a title belongs to a channel.

Titles airing soon come first and get an "On tonight 9:00p" ribbon.

## Keys

| Screen | Keys |
| --- | --- |
| Guide | Arrows move · Left past the first show selects the logo · Up from the first channel goes to the tabs, and Left from there to the channel lists · Enter on a logo opens On Demand (or plays the channel, if On Demand is off for the list) · Enter on a show on now watches it, on a later one opens its details |
| Search | Arrows move between the letters and the posters · or just type · Enter opens details |
| On Demand | Arrows move · Left from the first poster goes to the menu · Enter opens details · Esc/Backspace goes back |
| Details | Up/Down picks a section · Enter on Watch Now plays · Right goes into the episodes or showings |

## Live streams

The corner of every screen plays the last channel watched. It doesn't follow the focus, because every channel
passed would start another stream at the source.

The server keeps one connection per channel and shares it between viewers. It holds the last 10 seconds, so
full screen starts with video already buffered. A channel stays open for 10 seconds after everyone leaves it,
or until another one is opened, so changing channel works with a one-stream limit. If the source isn't ready,
the server keeps trying for 45 seconds.

Roku can't play an endless stream, so `/api/hls/<channel>/index.m3u8` offers the same shared connection as HLS. The
server cuts it into short segments in memory, without re-encoding.

**If a channel buffers**, open `http://<server>:8788/api/live` while it plays, or read `docker logs lineup-guide`
after leaving it. A `speed` under 1 means the video arrives slower than it plays, so the slowdown is in ErsatzTV or
Dispatcharr. With a speed of 1 or more, look at the network or the player.

## Develop

```sh
npm install
M3U_URL=... XMLTV_URL=... JELLYFIN_URL=... JELLYFIN_API_KEY=... npm run dev
npm test
```

The server (`server/`) parses M3U and XMLTV, matches channels to the library and proxies
live streams and Jellyfin images/video so the browser never sees your API key. Only
`/Items/*` and `/Videos/*` Jellyfin paths are passed through.
