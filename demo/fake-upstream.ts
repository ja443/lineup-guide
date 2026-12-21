/**
 * A stand-in for Dispatcharr (M3U + XMLTV) and Jellyfin, with made-up channels and titles,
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

const fmt = (t: number) => new Date(t).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const app = express();

app.get('/output/m3u', (_req, res) => {
  res.type('audio/x-mpegurl').send(['#EXTM3U', ...channels.flatMap((c) => [
    `#EXTINF:-1 tvg-id="${c.id}" tvg-chno="${c.num}" tvg-name="${c.name}" group-title="ErsatzTV",${c.name}`,
    `${base}/stream/${c.id}`,
  ])].join('\n'));
});

app.get('/output/epg', (_req, res) => {
  const start = Math.floor(Date.now() / HALF) * HALF - 2 * HALF;
  const parts = ['<?xml version="1.0" encoding="UTF-8"?><tv>'];
  for (const c of channels) parts.push(`<channel id="${c.id}"><display-name>${esc(c.name)}</display-name></channel>`);
  for (const c of channels) {
    let t = start, i = 0;
    while (t < start + 12 * 3_600_000) {
      const [title, slots] = c.shows[i++ % c.shows.length];
      const stop = t + slots * HALF;
      parts.push(`<programme start="${fmt(t)}" stop="${fmt(stop)}" channel="${c.id}"><title>${esc(title)}</title>` +
        `<desc>${esc(`${title} on ${c.name}.`)}</desc><episode-num system="xmltv_ns">0.${i}.</episode-num><rating><value>TV-PG</value></rating></programme>`);
      t = stop;
    }
  }
  parts.push('</tv>');
  res.type('application/xml').send(parts.join(''));
});

// A real-time test pattern per channel, if ffmpeg is installed (Dispatcharr sends MPEG-TS like this).
app.get('/stream/:id', (req, res) => {
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-re',
    '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-tune', 'zerolatency', '-g', '60', '-c:a', 'aac', '-f', 'mpegts', 'pipe:1']);
  ff.on('error', () => { if (!res.headersSent) res.status(404).end(); });
  res.type('video/mp2t');
  ff.stdout.pipe(res);
  req.on('close', () => ff.kill('SIGKILL'));
});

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
app.get('/jf/Items', (_req, res) => res.json({ Items: library, TotalRecordCount: library.length }));
app.get('/jf/Shows/:id/Episodes', (req, res) => res.json({ Items: [1, 2, 3, 4, 5].map((n) => ({ Id: `${req.params.id}-e${n}`, Name: `Episode ${n}`, ParentIndexNumber: 1, IndexNumber: n })) }));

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
