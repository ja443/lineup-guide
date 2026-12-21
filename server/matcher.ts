import type { M3uChannel } from './m3u.js';
import type { Programme } from './xmltv.js';
import type { LibraryItem } from './jellyfin.js';

export type MatchReason = 'tag' | 'studio' | 'epg';
export interface ChannelMatch {
  item: LibraryItem;
  reasons: MatchReason[];
  /** Next start time on this channel, if the item is in the EPG window. */
  nextAiring: number | null;
}

/** Lower-case, strip accents, punctuation, a leading "the", and trailing year like "(2019)". */
export function normTitle(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*\((19|20)\d{2}\)\s*$/, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/^the /, '')
    .trim();
}

/** Channel names often carry feed suffixes ("AMC HD East"); drop them for network matching. */
export function normNetwork(s: string): string {
  return normTitle(s)
    .replace(/\b(hd|uhd|4k|sd|fhd|east|west|pacific|us|usa|network|channel|tv)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const TAG_PREFIX = 'channel:';

export function matchChannel(
  channel: M3uChannel,
  programmes: Programme[],
  library: LibraryItem[],
  now = Date.now(),
): ChannelMatch[] {
  const channelKeys = new Set(
    [channel.name, channel.tvgId, channel.number].filter((x): x is string => !!x).map(normNetwork),
  );
  const network = normNetwork(channel.name);

  // EPG titles on this channel → earliest upcoming start (or most recent past airing).
  const airings = new Map<string, { next: number | null; years: Set<number> }>();
  for (const p of programmes) {
    const key = normTitle(p.title);
    let a = airings.get(key);
    if (!a) airings.set(key, (a = { next: null, years: new Set() }));
    if (p.year) a.years.add(p.year);
    if (p.stop > now && (a.next === null || p.start < a.next)) a.next = p.start;
  }

  const out: ChannelMatch[] = [];
  for (const item of library) {
    const reasons: MatchReason[] = [];
    if (item.tags.some((t) => t.toLowerCase().startsWith(TAG_PREFIX) && channelKeys.has(normNetwork(t.slice(TAG_PREFIX.length))))) {
      reasons.push('tag');
    }
    if (network.length >= 2 && item.studios.some((s) => normNetwork(s) === network)) reasons.push('studio');
    const air = airings.get(normTitle(item.name));
    // A movie with a year in the EPG must match that year, so remakes don't collide.
    const yearOk = !air || item.kind !== 'Movie' || air.years.size === 0 || item.year === null || air.years.has(item.year);
    if (air && yearOk) reasons.push('epg');
    if (reasons.length) out.push({ item, reasons, nextAiring: air && yearOk ? air.next : null });
  }

  // Upcoming airings first, then manual tags, then newest additions.
  out.sort((a, b) => {
    if ((a.nextAiring !== null) !== (b.nextAiring !== null)) return a.nextAiring !== null ? -1 : 1;
    if (a.nextAiring !== null && b.nextAiring !== null && a.nextAiring !== b.nextAiring) return a.nextAiring - b.nextAiring;
    return (b.item.addedAt ?? 0) - (a.item.addedAt ?? 0);
  });
  return out;
}
