import { XMLParser } from 'fast-xml-parser';

export interface EpgChannel { id: string; names: string[]; icon: string | null }
export interface Programme {
  channel: string;
  start: number; // epoch ms
  stop: number;
  title: string;
  subTitle: string | null;
  desc: string | null;
  episode: string | null;
  rating: string | null;
  year: number | null;
  categories: string[];
  icon: string | null;
}
export interface Epg { channels: EpgChannel[]; programmes: Programme[] }

const parser = new XMLParser({
  ignoreAttributes: false,
  htmlEntities: true, // also decodes &#39;, which Antennarr writes for every apostrophe
  attributeNamePrefix: '@',
  textNodeName: '#text',
  isArray: (name) => ['channel', 'programme', 'display-name', 'category', 'episode-num', 'title', 'sub-title', 'desc', 'rating', 'icon'].includes(name),
});

const text = (v: unknown): string | null => {
  if (v == null) return null;
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return text((v as Record<string, unknown>)['#text']);
  return String(v);
};

/** XMLTV time: "20261221190000 +0000" (offset optional, seconds optional). */
export function parseXmltvTime(s: string): number {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?\s*([+-]\d{4})?/.exec(s.trim());
  if (!m) return NaN;
  const [, y, mo, d, h, mi, sec = '00', off = '+0000'] = m;
  const utc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec);
  const sign = off[0] === '-' ? -1 : 1;
  const offMin = sign * (parseInt(off.slice(1, 3), 10) * 60 + parseInt(off.slice(3, 5), 10));
  return utc - offMin * 60_000;
}

export function parseXmltv(xml: string): Epg {
  const doc = parser.parse(xml);
  const tv = doc.tv ?? {};
  const channels: EpgChannel[] = (tv.channel ?? []).map((c: any) => ({
    id: String(c['@id']),
    names: (c['display-name'] ?? []).map(text).filter(Boolean),
    icon: c.icon?.[0]?.['@src'] ?? null,
  }));
  const programmes: Programme[] = (tv.programme ?? [])
    .map((p: any): Programme => {
      const episodes: any[] = p['episode-num'] ?? [];
      const onscreen = episodes.find((e) => e['@system'] === 'onscreen') ?? episodes.find((e) => e['@system'] !== 'dd_progid');
      const year = parseInt(text(p.date) ?? '', 10);
      return {
        channel: String(p['@channel']),
        start: parseXmltvTime(String(p['@start'])),
        stop: parseXmltvTime(String(p['@stop'] ?? p['@start'])),
        title: text(p.title) ?? 'Untitled',
        subTitle: text(p['sub-title']),
        desc: text(p.desc),
        episode: onscreen ? xmltvNsToLabel(onscreen) : null,
        rating: text(p.rating?.[0]?.value),
        year: Number.isFinite(year) ? year : null,
        categories: (p.category ?? []).map(text).filter(Boolean),
        icon: p.icon?.[0]?.['@src'] ?? null,
      };
    })
    .filter((p: Programme) => Number.isFinite(p.start) && Number.isFinite(p.stop));
  programmes.sort((a, b) => a.start - b.start);
  return { channels, programmes };
}

/** xmltv_ns is "season.episode.part", zero-based; onscreen is shown as-is. */
function xmltvNsToLabel(e: any): string | null {
  const raw = text(e);
  if (!raw) return null;
  if (e['@system'] !== 'xmltv_ns') return raw.trim();
  const [s, ep] = raw.split('.').map((x) => x.trim().split('/')[0]);
  const parts = [];
  if (s !== '' && s !== undefined && !isNaN(+s)) parts.push(`S${+s + 1}`);
  if (ep !== '' && ep !== undefined && !isNaN(+ep)) parts.push(`E${+ep + 1}`);
  return parts.length ? parts.join(' ') : null;
}
