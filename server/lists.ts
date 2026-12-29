import { parseM3u, type M3uChannel } from './m3u.js';
import { parseXmltv, type Epg, type Programme } from './xmltv.js';
import { normTitle } from './matcher.js';

export type ListId = 'dispatcharr' | 'antennarr';

export interface ListConfig {
  id: ListId;
  name: string;
  m3uUrl: string;
  xmltvUrl: string;
  /** Whether channels in this list have an On Demand page. */
  onDemand: boolean;
}

/** One source of channels, with its own guide. Lists refresh and fail independently. */
export class ChannelList {
  channels: M3uChannel[] = [];
  private epg: Epg = { channels: [], programmes: [] };
  private byChannel = new Map<string, Programme[]>();

  constructor(readonly config: ListConfig) {}

  get programmeCount() { return this.epg.programmes.length; }

  /** Returns what went wrong. The parts that did load are used, and the others keep what they had. */
  async refresh(): Promise<string[]> {
    const { name, m3uUrl, xmltvUrl } = this.config;
    const results = await Promise.allSettled([
      fetchText(m3uUrl).then((text) => { this.channels = this.adapt(parseM3u(text)); }),
      fetchText(xmltvUrl).then((text) => { this.epg = parseXmltv(text); this.indexProgrammes(); }),
    ]);
    return results.flatMap((r) => (r.status === 'rejected' ? [`${name}: ${r.reason?.message ?? r.reason}`] : []));
  }

  /** Programmes for a channel: by tvg-id, else by EPG display-name. */
  programmesFor(ch: M3uChannel): Programme[] {
    if (ch.tvgId && this.byChannel.has(ch.tvgId)) return this.byChannel.get(ch.tvgId)!;
    const wanted = normTitle(ch.name);
    const epgCh = this.epg.channels.find((c) => c.names.some((n) => normTitle(n) === wanted));
    return (epgCh && this.byChannel.get(epgCh.id)) || [];
  }

  /** What a channel is showing at a moment, if its guide says. */
  programmeAt(ch: M3uChannel, time: number): Programme | null {
    return this.programmesFor(ch).find((p) => p.start <= time && p.stop > time) ?? null;
  }

  private adapt(channels: M3uChannel[]): M3uChannel[] {
    const { id, m3uUrl } = this.config;
    return channels.map((ch) => ({
      ...ch,
      // Both lists can have a channel 5, so the list is part of the key.
      key: `${id}:${ch.key}`,
      ...(id === 'antennarr' ? { name: withoutNumber(ch), url: onSameHost(ch.url, m3uUrl) } : {}),
    }));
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

/** Antennarr writes "7. 24 Hours" when a channel's name starts with a number. */
const withoutNumber = ({ name, number }: M3uChannel) =>
  number && name.startsWith(`${number}. `) ? name.slice(number.length + 2) : name;

/**
 * Antennarr's playlist links use its advertised address, which is 127.0.0.1 unless it was changed.
 * The tuner that served the playlist also serves the streams, so use the address that is known to work.
 */
function onSameHost(url: string, playlistUrl: string): string {
  try {
    const { pathname, search } = new URL(url);
    return new URL(pathname + search, playlistUrl).href;
  } catch {
    return url;
  }
}

async function fetchText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    const cause = (e as Error).cause as Error | undefined;
    throw new Error(`GET ${url} → ${cause?.message || (e as Error).message}`);
  }
  if (!res.ok) throw new Error(`GET ${url} → HTTP ${res.status}`);
  return res.text();
}
