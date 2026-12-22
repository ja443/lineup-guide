import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, expect, it } from 'vitest';
import { LiveHub, type HubOptions } from '../server/live';
import { TsClock } from '../server/tsclock';

const servers: http.Server[] = [];
afterEach(() => servers.splice(0).forEach((s) => { s.closeAllConnections(); s.close(); }));
const listen = (h: http.RequestListener) => new Promise<string>((ok) => {
  const s = http.createServer(h).listen(0, () => ok(`http://127.0.0.1:${(s.address() as AddressInfo).port}`));
  servers.push(s);
});
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(done()).toBe(true);
};

async function setup({ limit = Infinity, startAfter = 0, options = {} as HubOptions } = {}) {
  const stats = { opened: 0, open: 0, refused: 0 };
  const born = Date.now();
  const upstream = await listen((req, res) => {
    if (req.url === '/bad') return void res.writeHead(404).end();
    if (stats.open >= limit || Date.now() - born < startAfter) { stats.refused++; return void res.writeHead(503).end(); }
    stats.opened++; stats.open++;
    res.writeHead(200, { 'content-type': 'video/mp2t' });
    const t = setInterval(() => res.write(Buffer.alloc(188, 0x47)), 5);
    req.on('close', () => { clearInterval(t); stats.open--; });
  });
  const hub = new LiveHub({ retryMs: 50, ...options });
  const app = express();
  app.get('/:ch', (req, res) => hub.watch(req.params.ch, `${upstream}/${req.params.ch}`, res));
  const base = await listen(app);
  const view = (ch: string) => {
    const seen = { bytes: 0, first: 0 };
    const req = http.get(`${base}/${ch}`, (r) => r.on('data', (d: Buffer) => { seen.first ||= d.length; seen.bytes += d.length; }).on('error', () => {}));
    req.on('error', () => {});
    return { seen, leave: () => req.destroy() };
  };
  return { stats, base, view };
}

it('continues one upstream from preview to full screen, with recent video up front', async () => {
  const { stats, view } = await setup();
  const preview = view('a');
  await until(() => preview.seen.bytes > 188 * 20);
  preview.leave();
  await new Promise((r) => setTimeout(r, 30));
  const full = view('a');
  await until(() => full.seen.bytes > 0);
  expect(full.seen.first).toBeGreaterThanOrEqual(188 * 20);
  expect(stats.opened).toBe(1);
});

it('changes channel at once when only one stream is allowed', async () => {
  const { stats, view } = await setup({ limit: 1 });
  for (const ch of ['a', 'b', 'c']) {
    const v = view(ch);
    await until(() => v.seen.bytes > 0);
    v.leave();
    await new Promise((r) => setTimeout(r, 30));
  }
  expect(stats).toMatchObject({ opened: 3, open: 1 });
});

it('keeps a viewer waiting with filler while the source is not ready', async () => {
  const { stats, view } = await setup({ startAfter: 400, options: { fillerAfterMs: 50 } });
  const v = view('a');
  await until(() => v.seen.bytes > 0);
  expect(stats.opened).toBe(0);
  await until(() => stats.opened === 1);
  expect(stats.refused).toBeGreaterThan(1);
});

it('compares the video clock with the bytes it gets', () => {
  const packet = (seconds: number) => {
    const p = Buffer.alloc(188, 0xff);
    const pcr = Math.round(seconds * 90_000);
    p.set([0x47, 0x01, 0x00, 0x20, 183, 0x10]);
    p.writeUInt32BE(Math.floor(pcr / 2), 6);
    p[10] = (pcr % 2) << 7;
    return p;
  };
  const clock = new TsClock();
  const all = Buffer.concat([10, 11, 12, 500, 501].map(packet));
  clock.push(all.subarray(0, 300)); // split inside a packet
  clock.push(all.subarray(300));
  expect(clock.mediaSeconds).toBeCloseTo(3);
  expect(clock.jumps).toBe(1);
});

it('reports a channel that will not start, and can try again', async () => {
  const { base } = await setup();
  expect((await fetch(`${base}/bad`)).status).toBe(502);
  expect((await fetch(`${base}/bad`)).status).toBe(502);
});
