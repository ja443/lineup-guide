export interface Programme {
  start: number; stop: number; title: string; subTitle: string | null; desc: string | null;
  episode: string | null; rating: string | null; year: number | null; categories: string[]; icon: string | null;
  /** The library title it shows, if there is one. */
  itemId: string | null;
}
export interface ChannelList { id: string; name: string; onDemand: boolean }
export interface GuideChannel { key: string; number: string | null; name: string; logo: string | null; programmes: Programme[] }
export interface Guide { start: number; end: number; channels: GuideChannel[] }
export interface OnDemandItem {
  id: string; name: string; kind: 'Movie' | 'Series'; year: number | null; rating: string | null; overview: string | null;
  runtimeMin: number | null; childCount: number | null; hasPoster: boolean;
  reasons: Array<'tag' | 'collection' | 'studio' | 'epg'>; nextAiring: number | null; isNew: boolean;
}
export interface OnDemand { channel: Omit<GuideChannel, 'programmes'>; jellyfin: boolean; items: OnDemandItem[] }
export interface Showing { key: string; number: string | null; name: string; /** Set when there is more than one list. */ list: string | null; start: number; stop: number; subTitle: string | null }
export interface Details {
  id: string; kind: 'Movie' | 'Series' | 'Episode'; name: string;
  seriesId: string | null; seriesName: string | null; season: number | null; episode: number | null; posterId: string | null;
  overview: string | null; rating: string | null; score: number | null; genres: string[]; studios: string[];
  year: number | null; premiered: number | null; runtimeMin: number | null; badges: string[];
  people: Array<{ id: string; name: string; role: string | null; hasPhoto: boolean }>;
  showings: Showing[];
}
export type SearchItem = Pick<OnDemandItem, 'id' | 'name' | 'kind' | 'year' | 'hasPoster'>;
export interface SearchResult { jellyfin: boolean; total: number; items: SearchItem[] }
export interface Episode { id: string; name: string; season: number | null; episode: number | null; overview: string | null }

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

export const api = {
  lists: () => get<ChannelList[]>('/api/lists'),
  guide: (list: string, start: number, hours: number) => get<Guide>(`/api/guide?${new URLSearchParams({ list, start: String(start), hours: String(hours) })}`),
  onDemand: (key: string) => get<OnDemand>(`/api/channels/${encodeURIComponent(key)}/ondemand`),
  details: (id: string) => get<Details>(`/api/items/${encodeURIComponent(id)}`),
  search: (q: string, kind: string, offset: number) => get<SearchResult>(`/api/search?${new URLSearchParams({ q, kind, offset: String(offset) })}`),
  episodes: (id: string) => get<Episode[]>(`/api/items/${encodeURIComponent(id)}/episodes`),
  play: (id: string) => get<{ url: string }>(`/api/play/${encodeURIComponent(id)}`),
  liveUrl: (key: string) => `/api/live/${encodeURIComponent(key)}`,
  posterUrl: (id: string, h = 600) => `/api/jf/Items/${encodeURIComponent(id)}/Images/Primary?maxHeight=${h}&quality=90`,
};
