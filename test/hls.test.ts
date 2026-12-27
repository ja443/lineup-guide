import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { Segmenter } from '../server/hls';
import { LiveHub } from '../server/live';

const VIDEO = 0x100;

function packet(pid: number, payload: number[], { key = false } = {}): Buffer {
  const p = Buffer.alloc(188, 0xff);
  p.set([0x47, 0x40 | (pid >> 8), pid & 0xff, 0x30]);
  const fill = 188 - 5 - payload.length;
  p[4] = fill;
  p[5] = key ? 0x40 : 0;
  p.set(payload, 5 + fill);
  return p;
}
const tables = [
  packet(0, [0, 0x00, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xf0, 0x00, 0, 0, 0, 0]), // programme 1 at PID 0x1000
  packet(0x1000, [0, 0x02, 0xb0, 18, 0, 1, 0xc1, 0, 0, 0xe1, 0, 0xf0, 0, 0x1b, 0xe1, 0x00, 0xf0, 0, 0, 0, 0, 0]), // H.264 at 0x100
];
function picture(seconds: number, key: boolean): Buffer {
  const t = Math.round(seconds * 90_000);
  const hi = Math.floor(t / 2 ** 30), mid = Math.floor(t / 2 ** 15) & 0x7fff, low = t & 0x7fff;
  return packet(VIDEO, [0, 0, 1, 0xe0, 0, 0, 0x80, 0x80, 5, 0x21 | (hi << 1), mid >> 7, ((mid << 1) & 0xff) | 1, low >> 7, ((low << 1) & 0xff) | 1], { key });
}
/** Four pictures a second, with a keyframe every second. */
const video = (from: number, to: number) =>
  Array.from({ length: (to - from) * 4 }, (_, i) => picture(from + i / 4, i % 4 === 0));

const durations = (playlist: string) => [...playlist.matchAll(/#EXTINF:([\d.]+)/g)].map((m) => Number(m[1]));

it('cuts at keyframes and starts every segment with the tables', () => {
  const s = new Segmenter(100);
  const all = Buffer.concat([picture(9.75, false), ...tables, ...video(10, 19)]);
  for (let i = 0; i < all.length; i += 500) s.push(all.subarray(i, i + 500)); // split inside packets
  const playlist = s.playlist((n) => `${n}.ts`);
  expect(durations(playlist)).toEqual([2, 2, 2, 2]);
  expect(playlist).toContain('#EXT-X-MEDIA-SEQUENCE:100\n');
  expect(playlist).toContain('#EXT-X-TARGETDURATION:2\n');
  expect(playlist).not.toContain('DISCONTINUITY\n');
  const first = s.segment(100)!;
  expect(first.length).toBe(188 * (2 + 8));
  expect(first.subarray(0, 376)).toEqual(Buffer.concat(tables));
  expect(s.segment(99)).toBeUndefined();
});

it('marks where the clock restarts, and keeps counting after old segments are gone', () => {
  const s = new Segmenter(1);
  s.push(Buffer.concat([...tables, ...video(1000, 1005), ...video(0, 5)]));
  const playlist = s.playlist((n) => `${n}.ts`);
  expect(durations(playlist)).toEqual([2, 2, 1, 2, 2]);
  expect(playlist).toMatch(/3\.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:2\.000,\n4\.ts/);
  expect(playlist).toContain('#EXT-X-DISCONTINUITY-SEQUENCE:1\n');
  s.push(Buffer.concat(video(5, 200)));
  const later = s.playlist((n) => `${n}.ts`);
  expect(later).toContain('#EXT-X-DISCONTINUITY-SEQUENCE:2\n');
  expect(durations(later)).toHaveLength(15);
  expect(s.segment(1)).toBeUndefined();
});

it('goes through a wrap of the 33-bit clock', () => {
  const s = new Segmenter(1);
  const wrap = 2 ** 33 / 90_000;
  s.push(Buffer.concat([...tables, ...Array.from({ length: 40 }, (_, i) => picture((wrap - 5 + i / 4) % wrap, i % 4 === 0))]));
  const playlist = s.playlist((n) => `${n}.ts`);
  expect(durations(playlist)).toEqual([2, 2, 2, 2]);
  expect(playlist).not.toContain('DISCONTINUITY\n');
});

const servers: http.Server[] = [];
afterEach(() => servers.splice(0).forEach((s) => { s.closeAllConnections(); s.close(); }));

it('lets an HLS player change channel when the source allows one stream, and hangs up after it leaves', async () => {
  const stats = { open: 0 };
  const server = http.createServer((req, res) => {
    stats.open++;
    res.write(Buffer.concat([...tables, ...video(0, 12)]));
    req.on('close', () => { stats.open--; });
  }).listen(0);
  servers.push(server);
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const hub = new LiveHub({ hlsLeaseMs: 60 });
  const tune = (key: string) => hub.playlist(key, url, 'tv', (n) => `${n}.ts`);

  expect(durations(await tune('a')).length).toBeGreaterThan(2);
  await tune('b');
  await new Promise((r) => setTimeout(r, 20));
  expect(hub.status()).toMatchObject([{ channel: 'b', viewers: 1 }]);
  expect(stats.open).toBe(1);
  await new Promise((r) => setTimeout(r, 100)); // the player went quiet
  expect(hub.status()).toMatchObject([{ channel: 'b', viewers: 0 }]);
  await tune('c');
  hub.release('tv');
  expect(hub.status()).toMatchObject([{ channel: 'c', viewers: 0 }]);
});

it('tells an HLS player when a channel will not start', async () => {
  const server = http.createServer((_req, res) => void res.writeHead(404).end()).listen(0);
  servers.push(server);
  const hub = new LiveHub();
  await expect(hub.playlist('a', `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, 'tv', String)).rejects.toThrow('HTTP 404');
});
