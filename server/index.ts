import express from 'express';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configFromEnv, Store } from './store.js';
import type { ChannelList } from './lists.js';
import { LiveHub } from './live.js';
import { matchChannel } from './matcher.js';
import { searchLibrary } from './search.js';

const config = configFromEnv();
const store = new Store(config);
const live = new LiveHub();
const app = express();
const PORT = Number(process.env.PORT || 8787);
const NEW_DAYS = 14;

app.get('/api/status', (_req, res) => {
  res.json({
    lists: store.lists.map((l) => ({ ...summary(l), channels: l.channels.length, programmes: l.programmeCount })),
    libraryItems: store.library.length,
    jellyfin: Boolean(store.jellyfin),
    ...store.lastRefresh,
  });
});

const summary = ({ config: { id, name, onDemand } }: ChannelList) => ({ id, name, onDemand });

/** The channel lists the guide can switch between. */
app.get('/api/lists', (_req, res) => {
  res.json(store.lists.map(summary));
});

/** Channels in one list with programmes overlapping [start, start + hours). */
app.get('/api/guide', (req, res) => {
  const list = store.list(typeof req.query.list === 'string' ? req.query.list : undefined);
  if (!list) return res.status(404).json({ error: 'Unknown channel list' });
  const start = Number(req.query.start) || Date.now();
  const hours = Math.min(Number(req.query.hours) || 3, 24);
  const end = start + hours * 3_600_000;
  res.json({
    start,
    end,
    channels: list.channels.map((ch) => ({
      key: ch.key,
      number: ch.number,
      name: ch.name,
      logo: ch.logo,
      programmes: list.programmesFor(ch)
        .filter((p) => p.stop > start && p.start < end)
        .map((p) => store.programmeJson(p)),
    })),
  });
});

/** What is on now, for the players' info banner: /api/now?key=<channel>&key=<channel>. */
app.get('/api/now', (req, res) => {
  const keys = [req.query.key ?? []].flat().filter((k) => typeof k === 'string');
  res.json({ channels: store.onNow(keys.slice(0, 100)) });
});

app.get('/api/channels/:key/ondemand', (req, res) => {
  const found = store.find(req.params.key);
  if (!found) return res.status(404).json({ error: 'Unknown channel' });
  const { list, channel: ch } = found;
  if (!list.config.onDemand) return res.status(404).json({ error: `On Demand is off for ${list.config.name}` });
  const now = Date.now();
  const matches = matchChannel(ch, list.programmesFor(ch), store.library, now);
  res.json({
    channel: { key: ch.key, number: ch.number, name: ch.name, logo: ch.logo },
    jellyfin: Boolean(store.jellyfin),
    items: matches.map(({ item, reasons, nextAiring }) => ({
      ...item,
      reasons,
      nextAiring,
      isNew: item.addedAt !== null && now - item.addedAt < NEW_DAYS * 86_400_000,
    })),
  });
});

/** The whole library, whether or not a title belongs to a channel. An empty q lists everything, A to Z. */
app.get('/api/search', (req, res) => {
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const kind = text(req.query.kind);
  const all = searchLibrary(store.library, text(req.query.q), kind === 'Movie' || kind === 'Series' ? kind : null);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200);
  res.json({
    jellyfin: Boolean(store.jellyfin),
    total: all.length,
    items: all.slice(offset, offset + limit).map(({ id, name, kind, year, hasPoster }) => ({ id, name, kind, year, hasPoster })),
  });
});

/** Everything the details page shows about a movie, series or episode. */
app.get('/api/items/:id', async (req, res) => {
  if (!store.jellyfin) return res.status(503).json({ error: 'Jellyfin is not configured' });
  try {
    const details = await store.jellyfin.details(req.params.id);
    res.json({ ...details, showings: store.showingsOf(details.seriesId ?? details.id) });
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message) });
  }
});

app.get('/api/items/:id/episodes', async (req, res) => {
  if (!store.jellyfin) return res.status(503).json({ error: 'Jellyfin is not configured' });
  try {
    res.json(await store.jellyfin.episodes(req.params.id));
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message) });
  }
});

/** HLS URL for a library item, routed through the Jellyfin proxy below so the API key stays on the server. */
app.get('/api/play/:id', (req, res) => {
  const id = encodeURIComponent(req.params.id);
  const q = new URLSearchParams({
    MediaSourceId: req.params.id,
    DeviceId: 'lineup-guide',
    PlaySessionId: randomUUID().replace(/-/g, ''),
    VideoCodec: 'h264',
    AudioCodec: 'aac',
    TranscodingMaxAudioChannels: '2',
    SegmentContainer: 'ts',
  });
  res.json({ url: `/api/jf/Videos/${id}/master.m3u8?${q}` });
});

/** Read-only pass-through for posters and video only, never the rest of the Jellyfin API. */
app.get(/^\/api\/jf\/((?:Items|Videos)\/.+)$/, async (req, res) => {
  const jf = store.jellyfin;
  if (!jf) return res.status(503).end();
  const rest = (req.params as unknown as string[])[0];
  const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  await pipeUpstream(`${jf.baseUrl}/${rest}${qs}`, { Authorization: jf.authHeader }, req, res);
});

/** Open live streams and how well they keep up, to tell a slow source from a slow player. */
app.get('/api/live', (_req, res) => {
  res.json(live.status().map((s) => ({ ...s, channel: store.find(s.channel)?.channel.name ?? s.channel })));
});

/** Live stream for a channel, proxied so the browser avoids CORS and mixed-content problems. ?fresh=1 joins at the live edge. */
app.get('/api/live/:key', (req, res) => {
  const ch = store.find(req.params.key)?.channel;
  if (!ch) return res.status(404).end();
  req.socket.setNoDelay(true);
  live.watch(ch.key, ch.url, res, req.query.fresh === '1');
});

/**
 * The same live streams as HLS, for players that need it (the Roku app). `client` is any id the player keeps:
 * it is on one channel at a time, and can say that it has stopped.
 */
app.get('/api/hls/:key/index.m3u8', async (req, res) => {
  const ch = store.find(req.params.key)?.channel;
  if (!ch) return res.status(404).json({ error: 'Unknown channel' });
  const client = String(req.query.client ?? req.ip);
  try {
    const playlist = await live.playlist(ch.key, ch.url, client, (seq) => `${seq}.ts?client=${encodeURIComponent(client)}`);
    res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(playlist);
  } catch (e) {
    res.status(502).json({ error: String((e as Error).message) });
  }
});

app.get('/api/hls/:key/:seq.ts', (req, res) => {
  const data = live.segment(req.params.key, Number(req.params.seq), String(req.query.client ?? req.ip));
  if (!data) return res.status(404).end();
  res.set({ 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' }).send(data);
});

app.post('/api/hls/stop', (req, res) => {
  live.release(String(req.query.client ?? req.ip));
  res.status(204).end();
});

async function pipeUpstream(url: string, headers: Record<string, string>, req: express.Request, res: express.Response) {
  const ac = new AbortController();
  req.on('close', () => ac.abort());
  try {
    const up = await fetch(url, { headers, signal: ac.signal, redirect: 'follow' });
    res.status(up.status);
    for (const h of ['content-type', 'content-length', 'cache-control', 'last-modified', 'etag']) {
      const v = up.headers.get(h);
      if (v) res.setHeader(h, v);
    }
    if (!up.body) return res.end();
    Readable.fromWeb(up.body as any).on('error', () => res.end()).pipe(res);
  } catch (e) {
    if (!ac.signal.aborted && !res.headersSent) res.status(502).json({ error: String((e as Error).message) });
  }
}

// Production: serve the built client.
if (process.env.NODE_ENV === 'production') {
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

await store.refreshAll();
setInterval(() => void store.refreshAll(), config.refreshMinutes * 60_000).unref();
app.listen(PORT, () => console.log(`Lineup Guide on http://localhost:${PORT}`));
