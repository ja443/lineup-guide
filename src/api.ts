export interface Programme {
  start: number; stop: number; title: string; subTitle: string | null; desc: string | null;
  episode: string | null; rating: string | null; year: number | null; categories: string[]; icon: string | null;
}
export interface GuideChannel { key: string; number: string | null; name: string; logo: string | null; programmes: Programme[] }
export interface Guide { start: number; end: number; channels: GuideChannel[] }
export interface OnDemandItem {
  id: string; name: string; kind: 'Movie' | 'Series'; year: number | null; rating: string | null; overview: string | null;
  runtimeMin: number | null; childCount: number | null; hasPoster: boolean;
  reasons: Array<'tag' | 'studio' | 'epg'>; nextAiring: number | null; isNew: boolean;
}
export interface OnDemand { channel: Omit<GuideChannel, 'programmes'>; jellyfin: boolean; items: OnDemandItem[] }
export interface Episode { id: string; name: string; season: number | null; episode: number | null; overview: string | null }

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

export const api = {
  guide: (start: number, hours: number) => get<Guide>(`/api/guide?start=${start}&hours=${hours}`),
  onDemand: (key: string) => get<OnDemand>(`/api/channels/${encodeURIComponent(key)}/ondemand`),
  episodes: (id: string) => get<Episode[]>(`/api/items/${encodeURIComponent(id)}/episodes`),
  play: (id: string) => get<{ url: string }>(`/api/play/${encodeURIComponent(id)}`),
  liveUrl: (key: string) => `/api/live/${encodeURIComponent(key)}`,
  posterUrl: (id: string, h = 600) => `/api/jf/Items/${encodeURIComponent(id)}/Images/Primary?maxHeight=${h}&quality=90`,
};
