import { afterEach, expect, it, vi } from 'vitest';
import { configFromEnv, Store } from '../server/store';

const DISPATCHARR = { M3U_URL: 'http://d/m3u', XMLTV_URL: 'http://d/epg' };
const ANTENNARR = { ANTENNARR_URL: 'http://ant:39193' };
const m3u = (...rows: string[]) => ['#EXTM3U', ...rows].join('\n');
const epg = (channel: string, title: string) =>
  `<tv><programme start="20261221190000 +0000" stop="20261221200000 +0000" channel="${channel}"><title>${title}</title></programme></tv>`;

const upstream: Record<string, string | undefined> = {
  'http://d/m3u': m3u('#EXTINF:-1 tvg-id="5" tvg-chno="5",Retro', 'http://d/stream/5'),
  'http://d/epg': epg('5', 'Main Street'),
  'http://ant:39193/playlist.m3u': m3u('#EXTINF:-1 tvg-id="5" tvg-chno="5",5. 24 Hours', 'http://127.0.0.1:9192/stream/5'),
  'http://ant:39193/guide.xml': epg('5', 'Harbor&#39;s Edge'),
};
const serve = (pages: typeof upstream) => vi.stubGlobal('fetch', async (url: string) =>
  (pages[url] === undefined ? new Response('', { status: 404 }) : new Response(pages[url])));
afterEach(() => vi.unstubAllGlobals());

const load = async (pages = upstream, env = {}) => {
  serve(pages);
  const store = new Store(configFromEnv({ ...DISPATCHARR, ...ANTENNARR, ...env }));
  await store.refreshAll();
  return store;
};

it('reads the settings of each list', () => {
  expect(configFromEnv(DISPATCHARR).lists).toMatchObject([{ id: 'dispatcharr', onDemand: true }]);
  expect(configFromEnv({ ...DISPATCHARR, ...ANTENNARR, ANTENNARR_ON_DEMAND: 'false' }).lists)
    .toMatchObject([{ id: 'dispatcharr', onDemand: true }, { id: 'antennarr', onDemand: false }]);
  expect(configFromEnv({ ...DISPATCHARR, DISPATCHARR_ON_DEMAND: 'Off' }).lists[0].onDemand).toBe(false);
  expect(configFromEnv(ANTENNARR).lists.map((l) => l.id)).toEqual(['antennarr']);
  expect(() => configFromEnv({})).toThrow('M3U_URL');
  expect(() => configFromEnv({ ...DISPATCHARR, DISPATCHARR_ON_DEMAND: 'nope' })).toThrow('DISPATCHARR_ON_DEMAND');
});

it.each(['http://ant:39193', 'http://ant:39193/', 'http://ant:39193/playlist.m3u', 'http://ant:39193/guide.xml'])('accepts %s for Antennarr', (ANTENNARR_URL) => {
  expect(configFromEnv({ ANTENNARR_URL }).lists[0]).toMatchObject({ m3uUrl: 'http://ant:39193/playlist.m3u', xmltvUrl: 'http://ant:39193/guide.xml' });
});

it('keeps the same channel number apart in two lists', async () => {
  const store = await load();
  const titles = ['dispatcharr:5', 'antennarr:5'].map((key) => {
    const { list, channel } = store.find(key)!;
    return [channel.name, channel.url, list.programmesFor(channel)[0].title];
  });
  expect(titles).toEqual([
    ['Retro', 'http://d/stream/5', 'Main Street'],
    ['24 Hours', 'http://ant:39193/stream/5', "Harbor's Edge"],
  ]);
});

it('shows Antennarr channels when its guide is off, and Dispatcharr when Antennarr is down', async () => {
  const noGuide = await load({ ...upstream, 'http://ant:39193/guide.xml': undefined });
  expect(noGuide.list('antennarr')!.channels).toHaveLength(1);
  expect(noGuide.lastRefresh.error).toContain('Antennarr');

  const down = await load({ 'http://d/m3u': upstream['http://d/m3u'], 'http://d/epg': upstream['http://d/epg'] });
  expect(down.list()!.channels).toHaveLength(1);
  expect(down.list()!.programmeCount).toBe(1);
});

it('tells what is on now, and skips channels that are gone', async () => {
  const store = await load();
  const during = Date.UTC(2026, 11, 21, 19, 30);
  expect(store.onNow(['antennarr:5', 'dispatcharr:gone', 'dispatcharr:5'], during)).toMatchObject([
    { key: 'antennarr:5', number: '5', name: '24 Hours', now: { title: "Harbor's Edge", itemId: null } },
    { key: 'dispatcharr:5', name: 'Retro', now: { title: 'Main Street' } },
  ]);
  expect(store.onNow(['dispatcharr:5'], Date.UTC(2026, 11, 21, 20))[0].now).toBeNull();
});
