import type { M3uChannel } from './m3u.js';
import type { Programme } from './xmltv.js';
import { ChannelList, type ListConfig } from './lists.js';
import { JellyfinClient, type LibraryItem } from './jellyfin.js';
import { channelTags, namesChannel, normTitle } from './matcher.js';

export interface Config {
  /** In the order the guide offers them; the first is the default. */
  lists: ListConfig[];
  jellyfinUrl: string | null;
  jellyfinApiKey: string | null;
  jellyfinUserId: string | null;
  refreshMinutes: number;
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): Config {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`Missing required setting ${k} (see README)`);
    return v;
  };
  const onUnlessOff = (k: string) => {
    const v = (env[k] ?? '').trim().toLowerCase();
    if (['', 'true', 'yes', 'on', '1'].includes(v)) return true;
    if (['false', 'no', 'off', '0'].includes(v)) return false;
    throw new Error(`${k} must be "true" or "false", not "${env[k]}"`);
  };

  const lists: ListConfig[] = [];
  // Dispatcharr can be left out only when Antennarr is there instead.
  if (env.M3U_URL || env.XMLTV_URL || !env.ANTENNARR_URL) {
    lists.push({
      id: 'dispatcharr', name: 'Dispatcharr', m3uUrl: need('M3U_URL'), xmltvUrl: need('XMLTV_URL'),
      onDemand: onUnlessOff('DISPATCHARR_ON_DEMAND'),
    });
  }
  if (env.ANTENNARR_URL) {
    // The tuner's address, or either of the links that Antennarr shows for it.
    const tuner = env.ANTENNARR_URL.trim().replace(/\/(playlist\.m3u|guide\.xml)?(\?.*)?$/, '');
    if (!/^https?:\/\//.test(tuner)) throw new Error('ANTENNARR_URL must start with http:// or https://');
    lists.push({
      id: 'antennarr', name: 'Antennarr', m3uUrl: `${tuner}/playlist.m3u`, xmltvUrl: `${tuner}/guide.xml`,
      onDemand: onUnlessOff('ANTENNARR_ON_DEMAND'),
    });
  }
  return {
    lists,
    jellyfinUrl: env.JELLYFIN_URL || null,
    jellyfinApiKey: env.JELLYFIN_API_KEY || null,
    jellyfinUserId: env.JELLYFIN_USER_ID || null,
    refreshMinutes: Number(env.REFRESH_MINUTES || 30),
  };
}

export class Store {
  readonly lists: ChannelList[];
  library: LibraryItem[] = [];
  jellyfin: JellyfinClient | null;
  lastRefresh: { guide: number | null; library: number | null; error: string | null } = { guide: null, library: null, error: null };
  private byTitle = new Map<string, LibraryItem[]>();

  constructor(readonly config: Config) {
    this.lists = config.lists.map((l) => new ChannelList(l));
    this.jellyfin = config.jellyfinUrl && config.jellyfinApiKey
      ? new JellyfinClient(config.jellyfinUrl, config.jellyfinApiKey, config.jellyfinUserId ?? undefined)
      : null;
  }

  async refreshGuide(): Promise<string[]> {
    const problems = (await Promise.all(this.lists.map((l) => l.refresh()))).flat();
    if (!problems.length) this.lastRefresh.guide = Date.now();
    return problems;
  }

  async refreshLibrary(): Promise<void> {
    if (!this.jellyfin) return;
    const library = await this.jellyfin.libraryItems();
    const byId = new Map(library.map((i) => [i.id, i]));
    const channels = this.lists.filter((l) => l.config.onDemand).flatMap((l) => l.channels);
    const collections = await this.jellyfin.channelCollections(({ name, tags }) =>
      [name.replace(/\s+collection$/i, ''), ...channelTags(tags)].filter((n) => channels.some((ch) => namesChannel(n, ch))));
    for (const { channels: names, itemIds } of collections) {
      for (const id of itemIds) byId.get(id)?.collections.push(...names);
    }
    this.library = library;
    this.byTitle.clear();
    for (const item of library) {
      const key = normTitle(item.name);
      const same = this.byTitle.get(key);
      if (same) same.push(item);
      else this.byTitle.set(key, [item]);
    }
    this.lastRefresh.library = Date.now();
  }

  /** The library title a programme is showing, if there is exactly one it can be. */
  itemFor(p: Pick<Programme, 'title' | 'year'>): LibraryItem | null {
    const found = (this.byTitle.get(normTitle(p.title)) ?? [])
      .filter((i) => i.kind !== 'Movie' || p.year === null || i.year === null || i.year === p.year);
    return found.length === 1 ? found[0] : null;
  }

  /** Current and coming airings of a library title on any channel, soonest first. */
  showingsOf(itemId: string, now = Date.now()) {
    const item = this.library.find((i) => i.id === itemId);
    if (!item) return [];
    const title = normTitle(item.name);
    return this.lists
      .flatMap((list) => list.channels.flatMap((ch) => list.programmesFor(ch)
        .filter((p) => p.stop > now && normTitle(p.title) === title && this.itemFor(p)?.id === itemId)
        .map((p) => ({
          key: ch.key, number: ch.number, name: ch.name, list: this.lists.length > 1 ? list.config.name : null,
          start: p.start, stop: p.stop, subTitle: p.subTitle,
        }))))
      .sort((a, b) => a.start - b.start)
      .slice(0, 12);
  }

  /** What is on right now on each of these channels, in the same order. Channels that no longer exist are left out. */
  onNow(keys: string[], now = Date.now()) {
    return keys.flatMap((key) => {
      const found = this.find(key);
      if (!found) return [];
      const { list, channel: ch } = found;
      const show = list.programmeAt(ch, now);
      return [{
        key, number: ch.number, name: ch.name, logo: ch.logo,
        now: show && this.programmeJson(show),
      }];
    });
  }

  /** A programme the way the apps get it. */
  programmeJson({ channel: _c, ...p }: Programme) {
    return { ...p, itemId: this.itemFor(p)?.id ?? null };
  }

  async refreshAll(): Promise<void> {
    // The guide first: collections are matched against its channel names.
    const errs = await this.refreshGuide();
    await this.refreshLibrary().catch((e) => { errs.push(String(e?.message ?? e)); });
    this.lastRefresh.error = errs.length ? errs.join('; ') : null;
    if (errs.length) console.error('[refresh]', this.lastRefresh.error);
  }

  /** The list with this id, or the first one when none is asked for. */
  list(id?: string): ChannelList | undefined {
    return id ? this.lists.find((l) => l.config.id === id) : this.lists[0];
  }

  /** A channel by its key, with the list it is in. */
  find(key: string): { list: ChannelList; channel: M3uChannel } | undefined {
    for (const list of this.lists) {
      const channel = list.channels.find((c) => c.key === key);
      if (channel) return { list, channel };
    }
    return undefined;
  }
}
