import type { LibraryItem } from './jellyfin.js';
import { normTitle } from './matcher.js';

/** Titles with a word starting with each typed word; names that start with the query come first. */
export function searchLibrary(library: LibraryItem[], query: string, kind: LibraryItem['kind'] | null): LibraryItem[] {
  const q = normTitle(query);
  const words = q.split(' ').filter(Boolean);
  return library
    .filter((i) => kind === null || i.kind === kind)
    .map((item) => ({ item, title: normTitle(item.name) }))
    .filter(({ title }) => words.every((w) => ` ${title}`.includes(` ${w}`)))
    .sort((a, b) => Number(b.title.startsWith(q)) - Number(a.title.startsWith(q)) || a.title.localeCompare(b.title, 'en', { numeric: true }))
    .map(({ item }) => item);
}
