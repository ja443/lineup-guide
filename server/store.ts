import { parseM3u, type M3uChannel } from './m3u.js';
import { parseXmltv, type Epg, type Programme } from './xmltv.js';
import { JellyfinClient, type LibraryItem } from './jellyfin.js';
import { channelTags, namesChannel, normTitle } from './matcher.js';

export interface Config {
  m3uUrl: string;
  xmltvUrl: string;
  jellyfinUrl: string | null;
  jellyfinApiKey: string | null;
  jellyfinUserId: string | null;
  refreshMinutes: number;
}

export function configFromEnv(env = process.env): Config {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`Missing required setting ${k} (see README)`);
    return v;
  };
  return {
    m3uUrl: need('M3U_URL'),
    xmltvUrl: need('XMLTV_URL'),
    jellyfinUrl: env.JELLYFIN_URL || null,
    jellyfinApiKey: env.JELLYFIN_API_KEY || null,
    jellyfinUserId: env.JELLYFIN_USER_ID || null,
    refreshMinutes: Number(env.REFRESH_MINUTES || 30),
  };
}

export class Store {
  channels: M3uChannel[] = [];
  epg: Epg = { channels: [], programmes: [] };
  library: LibraryItem[] = [];
  jellyfin: JellyfinClient | null;
  lastRefresh: { guide: number | null; library: number | null; error: string | null } = { guide: null, library: null, error: null };
  private byChannel = new Map<string, Programme[]>();
  private byTitle = new Map<string, LibraryItem[]>();

  constructor(readonly config: Config) {
    this.jellyfin = config.jellyfinUrl && config.jellyfinApiKey
      ? new JellyfinClient(config.jellyfinUrl, config.jellyfinApiKey, config.jellyfinUserId ?? undefined)
      : null;
  }

  async refreshGuide(): Promise<void> {
    const [m3u, xml] = await Promise.all([fetchText(this.config.m3uUrl), fetchText(this.config.xmltvUrl)]);
    this.channels = parseM3u(m3u);
    this.epg = parseXmltv(xml);
    this.indexProgrammes();
    this.lastRefresh.guide = Date.now();
  }

  async refreshLibrary(): Promise<void> {
    if (!this.jellyfin) return;
    const library = await this.jellyfin.libraryItems();
    const byId = new Map(library.map((i) => [i.id, i]));
    const collections = await this.jellyfin.channelCollections(({ name, tags }) =>
      [name.replace(/\s+collection$/i, ''), ...channelTags(tags)].filter((n) => this.channels.some((ch) => namesChannel(n, ch))));
    for (const { channels, itemIds } of collections) {
      for (const id of itemIds) byId.get(id)?.collections.push(...channels);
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
    return this.channels
      .flatMap((ch) => this.programmesFor(ch)
        .filter((p) => p.stop > now && normTitle(p.title) === title && this.itemFor(p)?.id === itemId)
        .map((p) => ({ key: ch.key, number: ch.number, name: ch.name, start: p.start, stop: p.stop, subTitle: p.subTitle })))
      .sort((a, b) => a.start - b.start)
      .slice(0, 12);
  }

  async refreshAll(): Promise<void> {
    // The guide first: collections are matched against its channel names.
    const results = [...await Promise.allSettled([this.refreshGuide()]), ...await Promise.allSettled([this.refreshLibrary()])];
    const errs = results.flatMap((r) => (r.status === 'rejected' ? [String(r.reason?.message ?? r.reason)] : []));
    this.lastRefresh.error = errs.length ? errs.join('; ') : null;
    if (errs.length) console.error('[refresh]', this.lastRefresh.error);
  }

  /** Programmes for an M3U channel: by tvg-id, else by EPG display-name. */
  programmesFor(ch: M3uChannel): Programme[] {
    if (ch.tvgId && this.byChannel.has(ch.tvgId)) return this.byChannel.get(ch.tvgId)!;
    const wanted = normTitle(ch.name);
    const epgCh = this.epg.channels.find((c) => c.names.some((n) => normTitle(n) === wanted));
    return (epgCh && this.byChannel.get(epgCh.id)) || [];
  }

  channel(key: string): M3uChannel | undefined {
    return this.channels.find((c) => c.key === key);
  }

  private indexProgrammes() {
    this.byChannel.clear();
    for (const p of this.epg.programmes) {
      let list = this.byChannel.get(p.channel);
      if (!list) this.byChannel.set(p.channel, (list = []));
      list.push(p);
    }
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
  return res.text();
}
