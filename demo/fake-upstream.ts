/**
 * A stand-in for Dispatcharr (M3U + XMLTV), an Antennarr tuner and Jellyfin, with made-up channels and titles,
 * so the app can be tried without a real server: `npm run demo`.
 */
import express from 'express';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.DEMO_PORT || 8899);
const base = `http://localhost:${PORT}`;
const HALF = 30 * 60_000;

const channels = [
  { id: 'nwv', num: 2, name: 'Northwave', shows: [['Harbor Lights', 1, 'Series'], ['Night Desk', 2, 'Series'], ['The Long Shore', 4, 'Movie']] },
  { id: 'smt', num: 4, name: 'Summit', shows: [['Ridge Runners', 2, 'Series'], ['Base Camp', 1, 'Series'], ['Whiteout', 3, 'Movie']] },
  { id: 'rtc', num: 5, name: 'Retro Classics', shows: [['Main Street USA', 1, 'Series'], ['The Hollow Inn', 1, 'Series'], ['Saturday Sweethearts', 3, 'Movie']] },
  { id: 'mrq', num: 7, name: 'Marquee Movies', shows: [['Ferryman', 4, 'Movie'], ['Glass Harbor', 4, 'Movie'], ['Static Bloom', 3, 'Movie'], ['Copper Moon', 4, 'Movie']] },
  { id: 'kgx', num: 9, name: 'Kids Galaxy', shows: [['Rocket Pals', 1, 'Series'], ['Tiny Rangers', 1, 'Series'], ['Moon Muffins', 3, 'Movie']] },
  { id: 'tmp', num: 13, name: 'Tempo', shows: [['Kitchen Clash', 2, 'Series'], ['Late Plates', 1, 'Series']] },
  { id: 'nws', num: 15, name: 'Newsline', shows: [['Evening Report', 1, 'Series'], ['Newsline Tonight', 2, 'Series']] },
  { id: 'fld', num: 11, name: 'Field Sports', shows: [['College Hoops Tonight', 4, 'Series']] },
] as const;

const antennarrChannels = [
  { id: 'a1', num: 4, name: 'Metro 4 News', shows: [['Morning Metro', 2, 'Series'], ["Harbor's Edge", 1, 'Series'], ['Ferryman', 4, 'Movie']] },
  { id: 'a2', num: 5, name: 'Lakeside 5', shows: [['Ridge Runners', 2, 'Series'], ['Quiz Hour', 2, 'Series']] },
  { id: 'a3', num: 7, name: '24 Hours', shows: [['World Now', 2, 'Series']] },
  { id: 'a4', num: 11, name: 'City Sports', shows: [['Game Night', 6, 'Series'], ['Late Scores', 1, 'Series']] },
] as const;
type DemoChannel = (typeof channels | typeof antennarrChannels)[number];

const fmt = (t: number) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/'/g, '&#39;');

const app = express();

app.get('/output/m3u', (_req, res) => {
  res.type('audio/x-mpegurl').send(['#EXTM3U', ...channels.flatMap((c) => [
    `#EXTINF:-1 tvg-id="${c.id}" tvg-chno="${c.num}" tvg-name="${c.name}" group-title="ErsatzTV",${c.name}`,
    `${base}/stream/${c.id}`,
  ])].join('\n'));
});

const guideXml = (channels: readonly DemoChannel[]) => {
  const start = Math.floor(Date.now() / HALF) * HALF - 2 * HALF;
  const parts = ['<?xml version="1.0" encoding="UTF-8"?><tv>'];
  for (const c of channels) parts.push(`<channel id="${c.id}"><display-name>${esc(c.name)}</display-name></channel>`);
  for (const c of channels) {
    let t = start, i = 0;
    while (t < start + 12 * 3_600_000) {
      const [title, slots, kind] = c.shows[i++ % c.shows.length];
      const stop = t + slots * HALF;
      parts.push(`<programme start="${fmt(t)}" stop="${fmt(stop)}" channel="${c.id}"><title>${esc(title)}</title>` +
        `<desc>${esc(`${title} on ${c.name}. A storm rolls in, old friends turn up, and everyone has to decide what they are really here for.`)}</desc><category>${kind}</category><category>Drama</category><episode-num system="xmltv_ns">0.${i}.</episode-num><rating><value>TV-PG</value></rating></programme>`);
      t = stop;
    }
  }
  parts.push('</tv>');
  return parts.join('');
};
app.get('/output/epg', (_req, res) => void res.type('application/xml').send(guideXml(channels)));

// A real-time test pattern per channel, if ffmpeg is installed (Dispatcharr sends MPEG-TS like this).
function testPattern(req: express.Request, res: express.Response) {
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-re',
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', '60', '-c:a', 'aac', '-f', 'mpegts', 'pipe:1']);
  ff.on('error', () => { if (!res.headersSent) res.status(404).end(); });
  res.type('video/mp2t');
  ff.stdout.pipe(res);
  req.on('close', () => ff.kill('SIGKILL'));
}
app.get('/stream/:id', testPattern);

// --- Antennarr stand-in: the same formats at a tuner's own port, with the unreachable stream links of its default setup. ---
const tuner = express();
tuner.get('/playlist.m3u', (_req, res) => {
  res.type('audio/x-mpegurl').send(['#EXTM3U', ...antennarrChannels.flatMap((c) => [
    `#EXTINF:-1 tvg-id="${c.id}" tvg-chno="${c.num}",${/^\d/.test(c.name) ? `${c.num}. ` : ''}${c.name}`,
    `http://127.0.0.1:1/stream/${c.id}`,
  ])].join('\n'));
});
tuner.get('/guide.xml', (_req, res) => void res.type('application/xml').send(guideXml(antennarrChannels)));
tuner.get('/stream/:id', testPattern);
tuner.listen(PORT - 1);

// --- Jellyfin stand-in ---
type JfItem = { Id: string; Name: string; Type: string; ProductionYear: number; OfficialRating: string; Studios: Array<{ Name: string }>; Tags: string[]; DateCreated: string; ChildCount?: number; RunTimeTicks?: number; ImageTags: { Primary: string } };
const library: JfItem[] = channels.flatMap((c, ci): JfItem[] => c.shows.map(([name, , kind], i): JfItem => ({
  Id: `${c.id}-${i}`, Name: name, Type: kind, ProductionYear: 2010 + ((ci + i) % 14), OfficialRating: kind === 'Movie' ? 'PG-13' : 'TV-PG',
  Studios: kind === 'Series' ? [{ Name: c.name }] : [], Tags: [], DateCreated: new Date(Date.now() - (ci * 3 + i) * 86_400_000).toISOString(),
  ChildCount: kind === 'Series' ? 1 + (i % 4) : undefined, RunTimeTicks: kind === 'Movie' ? 6_600_000_000 * 10 : undefined, ImageTags: { Primary: 'x' },
})));
// A library title that only the EPG ties to a channel is the common case for movies; one more tagged by hand:
library.push({ Id: 'tag-1', Name: 'Paper Boats', Type: 'Movie', ProductionYear: 2016, OfficialRating: 'PG', Studios: [], Tags: ['channel:Northwave'], DateCreated: new Date().toISOString(), ChildCount: undefined, RunTimeTicks: 5_880_000_000 * 10, ImageTags: { Primary: 'x' } });

app.get('/jf/Users', (_req, res) => res.json([{ Id: 'demo-user', Policy: { IsAdministrator: true } }]));
// Two titles that never air, to show that a collection named after a channel fills its On Demand page.
for (const [n, name] of ['Alpine Hearts', 'The Last Lift'].entries()) library.push({ ...library[2], Id: `col-${n}`, Name: name, Studios: [], ProductionYear: 2001 + n });
app.get('/jf/Items', (req, res) => {
  const Items = req.query.IncludeItemTypes === 'BoxSet' ? [{ Id: 'set-1', Name: 'Summit Collection', Type: 'BoxSet' }]
    : req.query.ParentId === 'set-1' ? library.filter((i) => i.Id.startsWith('col-'))
    : library;
  res.json({ Items, TotalRecordCount: Items.length });
});
app.get('/jf/Items/:id', (req, res) => {
  const [, seriesId, n] = /^(.*)-e(\d+)$/.exec(req.params.id) ?? [];
  const it = library.find((x) => x.Id === (seriesId ?? req.params.id));
  if (!it) return res.status(404).end();
  res.json({
    ...it, PremiereDate: `${it.ProductionYear}-06-28T00:00:00.0000000Z`, Genres: ['Drama', 'Comedy'], CommunityRating: 7.4,
    Overview: `${it.Name} follows a small crew whose plans never survive the first act. Old friends turn up, a storm rolls in, and everyone has to decide what they are really here for.`,
    People: ['Ada Quill', 'Ben Marlow', 'Cora Finch', 'Dev Rahal', 'Esme Vaughn'].map((Name, i) => ({ Id: `p${i}`, Name, Role: i < 4 ? `Role ${i + 1}` : '', Type: i < 4 ? 'Actor' : 'Director' })),
    ...(it.Type === 'Series' && !n ? {} : { RunTimeTicks: 23 * 600_000_000, MediaStreams: [{ Type: 'Video', Width: 1920 }, { Type: 'Audio', Channels: 6 }] }),
    ...(n ? { Id: req.params.id, Type: 'Episode', Name: `Episode ${n}`, SeriesId: it.Id, SeriesName: it.Name, ParentIndexNumber: Math.ceil(Number(n) / 5), IndexNumber: ((Number(n) - 1) % 5) + 1 } : {}),
  });
});
app.get('/jf/Shows/:id/Episodes', (req, res) => res.json({ Items: Array.from({ length: 15 }, (_, i) => ({ Id: `${req.params.id}-e${i + 1}`, Name: `Episode ${i + 1}`, ParentIndexNumber: Math.floor(i / 5) + 1, IndexNumber: (i % 5) + 1 })) }));

const palette = ['#3b4f7a', '#7a3b3b', '#3b6a5a', '#6a5a2e', '#5a3b7a', '#2e5f6a', '#7a5a3b', '#4a4a5e'];
app.get('/jf/Items/:id/Images/Primary', (req, res) => {
  const it = library.find((x) => x.Id === req.params.id);
  const name = esc(it?.Name ?? '?');
  const color = palette[Math.abs([...req.params.id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)) % palette.length];
  const words = name.split(' ');
  const lines = words.map((w, i) => `<text x="200" text-anchor="middle" y="${540 - (words.length - 1 - i) * 46}" font-family="Georgia, serif" font-size="40" font-weight="700" fill="#fff">${w}</text>`).join('');
  res.type('image/svg+xml').send(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600"><rect width="400" height="600" fill="${color}"/><rect y="380" width="400" height="220" fill="#0006"/>${lines}</svg>`);
});

app.listen(PORT, () => console.log(`Demo upstream on ${base} (M3U ${base}/output/m3u, XMLTV ${base}/output/epg, Jellyfin ${base}/jf)`));
