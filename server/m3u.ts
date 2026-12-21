export interface M3uChannel {
  /** Stable key: tvg-id when present, else channel number, else name. */
  key: string;
  tvgId: string | null;
  number: string | null;
  name: string;
  logo: string | null;
  group: string | null;
  url: string;
}

const ATTR = /([a-zA-Z0-9-]+)="([^"]*)"/g;

export function parseM3u(text: string): M3uChannel[] {
  const lines = text.split(/\r?\n/);
  const out: M3uChannel[] = [];
  let pending: Omit<M3uChannel, 'url' | 'key'> | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      const attrs: Record<string, string> = {};
      const head = line.slice(0, findTitleComma(line));
      for (const m of head.matchAll(ATTR)) attrs[m[1].toLowerCase()] = m[2];
      const title = line.slice(findTitleComma(line) + 1).trim();
      pending = {
        tvgId: attrs['tvg-id'] || null,
        number: attrs['tvg-chno'] || attrs['channel-number'] || null,
        name: title || attrs['tvg-name'] || 'Unknown',
        logo: attrs['tvg-logo'] || null,
        group: attrs['group-title'] || null,
      };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (pending) {
      const key = pending.tvgId || pending.number || pending.name;
      out.push({ ...pending, url: line, key });
      pending = null;
    }
  }
  return out;
}

/** The title follows the first comma that is outside a quoted attribute value. */
function findTitleComma(line: string): number {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ',' && !inQuote) return i;
  }
  return line.length;
}
