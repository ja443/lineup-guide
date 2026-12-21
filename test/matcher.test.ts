import { describe, expect, it } from 'vitest';
import { matchChannel, normNetwork, normTitle } from '../server/matcher';
import type { LibraryItem } from '../server/jellyfin';
import type { Programme } from '../server/xmltv';
import type { M3uChannel } from '../server/m3u';

const item = (p: Partial<LibraryItem> & { name: string }): LibraryItem => ({
  id: p.name, kind: 'Movie', year: null, rating: null, overview: null, studios: [], tags: [], collections: [],
  addedAt: null, runtimeMin: null, childCount: null, hasPoster: false, ...p,
});
const prog = (title: string, start: number, year: number | null = null): Programme => ({
  channel: 'c', start, stop: start + 1_800_000, title, subTitle: null, desc: null, episode: null, rating: null, year, categories: [], icon: null,
});
const channel: M3uChannel = { key: 'amc', tvgId: 'amc.us', number: '7', name: 'AMC HD', logo: null, group: null, url: 'x' };
const NOW = Date.UTC(2026, 11, 21, 19);

describe('normalisers', () => {
  it('normalises titles and networks', () => {
    expect(normTitle('The Lord of the Rings (2001)')).toBe('lord of the rings');
    expect(normTitle('Law & Order: SVU')).toBe('law and order svu');
    expect(normNetwork('AMC HD East')).toBe('amc');
  });
});

describe('matchChannel', () => {
  const library = [
    item({ name: 'Mad Men', kind: 'Series', studios: ['AMC'] }),
    item({ name: 'Ferryman', year: 2021 }),
    item({ name: 'Ferryman', year: 1999, id: 'old' }),
    item({ name: 'Hidden Gem', tags: ['channel:AMC'] }),
    item({ name: 'Unrelated', studios: ['HBO'] }),
  ];

  it('combines studio, EPG title and tag matches, upcoming first', () => {
    const res = matchChannel(channel, [prog('Ferryman', NOW + 3_600_000, 2021)], library, NOW);
    expect(res.map((r) => [r.item.id, r.reasons])).toEqual([
      ['Ferryman', ['epg']],
      ['Mad Men', ['studio']],
      ['Hidden Gem', ['tag']],
    ]);
    expect(res[0].nextAiring).toBe(NOW + 3_600_000);
  });

  it('includes everything in the channel\'s collection, airing or not', () => {
    const res = matchChannel(channel, [], [item({ name: 'Deep Cut', collections: ['AMC'] }), item({ name: 'Other', collections: ['HBO'] })], NOW);
    expect(res.map((r) => [r.item.id, r.reasons, r.nextAiring])).toEqual([['Deep Cut', ['collection'], null]]);
  });

  it('does not mix up channels whose names are only suffixes', () => {
    const usa = { ...channel, name: 'USA Network', tvgId: null };
    const res = matchChannel(usa, [], [item({ name: 'A', tags: ['channel:USA Network'] }), item({ name: 'B', tags: ['channel:TV Channel'] })], NOW);
    expect(res.map((r) => r.item.id)).toEqual(['A']);
  });

  it('keeps past airings as matches without a next airing', () => {
    const res = matchChannel(channel, [prog('The Ferryman', NOW - 7_200_000)], [item({ name: 'Ferryman' })], NOW);
    expect(res).toHaveLength(1);
    expect(res[0].nextAiring).toBeNull();
  });
});
