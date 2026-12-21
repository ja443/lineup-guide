import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, expect, it } from 'vitest';
import { LiveHub } from '../server/live';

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

async function setup() {
  const stats = { opened: 0, open: 0 };
  const upstream = await listen((req, res) => {
    if (req.url === '/bad') return void res.writeHead(503).end();
    stats.opened++; stats.open++;
    res.writeHead(200, { 'content-type': 'video/mp2t' });
    const t = setInterval(() => res.write(Buffer.alloc(188, 0x47)), 5);
    req.on('close', () => { clearInterval(t); stats.open--; });
  });
  const hub = new LiveHub();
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

it('keeps only the last abandoned channel open', async () => {
  const { stats, view } = await setup();
  for (const ch of ['a', 'b', 'c']) {
    const v = view(ch);
    await until(() => v.seen.bytes > 0);
    v.leave();
  }
  await until(() => stats.open === 1);
  expect(stats.opened).toBe(3);
});

it('reports a channel that will not start, and can try again', async () => {
  const { base } = await setup();
  expect((await fetch(`${base}/bad`)).status).toBe(502);
  expect((await fetch(`${base}/bad`)).status).toBe(502);
});
