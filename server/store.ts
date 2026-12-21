import { parseM3u, type M3uChannel } from './m3u.js';
import { parseXmltv, type Epg, type Programme } from './xmltv.js';
import { JellyfinClient, type LibraryItem } from './jellyfin.js';
import { normTitle } from './matcher.js';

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
    this.library = await this.jellyfin.libraryItems();
    this.lastRefresh.library = Date.now();
  }

  async refreshAll(): Promise<void> {
    const results = await Promise.allSettled([this.refreshGuide(), this.refreshLibrary()]);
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
