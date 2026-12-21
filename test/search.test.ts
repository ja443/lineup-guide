import { expect, it } from 'vitest';
import { searchLibrary } from '../server/search';
import type { LibraryItem } from '../server/jellyfin';

const library = ([['The Night Shift', 'Series'], ['Knight Rider', 'Series'], ['A Quiet Night', 'Movie'], ['Night Desk', 'Series']] as const)
  .map(([name, kind]) => ({ id: name, name, kind }) as LibraryItem);
const names = (q: string, kind: LibraryItem['kind'] | null = null) => searchLibrary(library, q, kind).map((i) => i.name);

it('matches the start of words, best first', () => {
  expect(names('nigh')).toEqual(['Night Desk', 'The Night Shift', 'A Quiet Night']);
  expect(names('night sh')).toEqual(['The Night Shift']);
  expect(names('zzz')).toEqual([]);
});

it('lists everything A to Z without a query, and filters by kind', () => {
  expect(names('')).toEqual(['A Quiet Night', 'Knight Rider', 'Night Desk', 'The Night Shift']);
  expect(names('', 'Movie')).toEqual(['A Quiet Night']);
});
