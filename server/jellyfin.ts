export interface LibraryItem {
  id: string;
  name: string;
  kind: 'Movie' | 'Series';
  year: number | null;
  rating: string | null;
  overview: string | null;
  studios: string[];
  tags: string[];
  /** Channels named by the Jellyfin collections this item is in. */
  collections: string[];
  addedAt: number | null;
  runtimeMin: number | null;
  childCount: number | null;
  hasPoster: boolean;
}

export interface Details {
  id: string;
  kind: 'Movie' | 'Series' | 'Episode';
  name: string;
  seriesId: string | null;
  seriesName: string | null;
  season: number | null;
  episode: number | null;
  /** Item whose Primary image is the poster. */
  posterId: string | null;
  overview: string | null;
  rating: string | null;
  score: number | null;
  genres: string[];
  studios: string[];
  year: number | null;
  premiered: number | null;
  runtimeMin: number | null;
  badges: string[];
  people: Array<{ id: string; name: string; role: string | null; hasPhoto: boolean }>;
}

export interface Episode {
  id: string;
  name: string;
  season: number | null;
  episode: number | null;
  overview: string | null;
}

export class JellyfinClient {
  private userId: string | null;

  constructor(readonly baseUrl: string, private readonly apiKey: string, userId?: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.userId = userId || null;
  }

  /** Header Jellyfin expects from API clients. */
  get authHeader(): string {
    return `MediaBrowser Client="Lineup Guide", Device="Server", DeviceId="lineup-guide", Version="0.1.0", Token="${this.apiKey}"`;
  }

  async get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const url = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: { Authorization: this.authHeader, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Jellyfin ${path} → HTTP ${res.status}`);
    return res.json() as Promise<T>;
  }

  /** API keys aren't tied to a user, but /Items needs one for user data; default to the first admin. */
  async resolveUserId(): Promise<string> {
    if (this.userId) return this.userId;
    const users = await this.get<Array<{ Id: string; Policy?: { IsAdministrator?: boolean } }>>('/Users');
    const pick = users.find((u) => u.Policy?.IsAdministrator) ?? users[0];
    if (!pick) throw new Error('Jellyfin returned no users');
    this.userId = pick.Id;
    return pick.Id;
  }

  async libraryItems(): Promise<LibraryItem[]> {
    const userId = await this.resolveUserId();
    const res = await this.get<{ Items: any[] }>('/Items', {
      userId,
      Recursive: 'true',
      IncludeItemTypes: 'Movie,Series',
      Fields: 'Studios,Tags,Overview,DateCreated,ChildCount,ProductionYear,OfficialRating',
      EnableImageTypes: 'Primary',
      Limit: '20000',
      // Otherwise Jellyfin can answer with a collection in place of the movies inside it.
      CollapseBoxSetItems: 'false',
    });
    return res.Items.map((i) => ({
      id: i.Id,
      name: i.Name,
      kind: i.Type === 'Series' ? 'Series' : 'Movie',
      year: i.ProductionYear ?? null,
      rating: i.OfficialRating ?? null,
      overview: i.Overview ?? null,
      studios: (i.Studios ?? []).map((s: any) => s.Name),
      tags: i.Tags ?? [],
      collections: [],
      addedAt: i.DateCreated ? Date.parse(i.DateCreated) : null,
      runtimeMin: i.RunTimeTicks ? Math.round(i.RunTimeTicks / 600_000_000) : null,
      childCount: i.ChildCount ?? null,
      hasPoster: Boolean(i.ImageTags?.Primary),
    }));
  }

  /**
   * Item ids (movies and series) in each collection that belongs to a channel, by its own name or
   * a channel tag on the collection. `wanted` picks out the channel names.
   */
  async channelCollections(wanted: (collection: { name: string; tags: string[] }) => string[]): Promise<Array<{ channels: string[]; itemIds: string[] }>> {
    const userId = await this.resolveUserId();
    const sets = await this.get<{ Items: any[] }>('/Items', { userId, Recursive: 'true', IncludeItemTypes: 'BoxSet', Fields: 'Tags' });
    const out: Array<{ channels: string[]; itemIds: string[] }> = [];
    for (const set of sets.Items) {
      const channels = wanted({ name: set.Name, tags: set.Tags ?? [] });
      if (!channels.length) continue;
      const children = await this.get<{ Items: any[] }>('/Items', { userId, ParentId: set.Id, CollapseBoxSetItems: 'false' });
      // A collection can also hold single seasons or episodes; those count as their series.
      out.push({ channels, itemIds: children.Items.map((c) => c.SeriesId ?? c.Id) });
    }
    return out;
  }

  async details(id: string): Promise<Details> {
    const userId = await this.resolveUserId();
    const i = await this.get<any>(`/Items/${encodeURIComponent(id)}`, { userId });
    const streams: any[] = i.MediaStreams ?? [];
    const width = Math.max(0, ...streams.filter((s) => s.Type === 'Video').map((s) => s.Width ?? 0));
    const channels = Math.max(0, ...streams.filter((s) => s.Type === 'Audio').map((s) => s.Channels ?? 0));
    return {
      id: i.Id,
      kind: i.Type === 'Series' || i.Type === 'Episode' ? i.Type : 'Movie',
      name: i.Name,
      seriesId: i.SeriesId ?? null,
      seriesName: i.SeriesName ?? null,
      season: i.ParentIndexNumber ?? null,
      episode: i.IndexNumber ?? null,
      posterId: i.Type === 'Episode' ? i.SeriesId ?? null : i.ImageTags?.Primary ? i.Id : null,
      overview: i.Overview ?? null,
      rating: i.OfficialRating ?? null,
      score: i.CommunityRating ?? null,
      genres: i.Genres ?? [],
      studios: (i.Studios ?? []).map((s: any) => s.Name),
      year: i.ProductionYear ?? null,
      premiered: i.PremiereDate ? Date.parse(i.PremiereDate) : null,
      runtimeMin: i.RunTimeTicks ? Math.round(i.RunTimeTicks / 600_000_000) : null,
      badges: [width >= 3200 ? '4K' : width >= 1200 ? 'HD' : null, channels >= 8 ? '7.1' : channels >= 6 ? '5.1' : null].filter((b) => b !== null),
      people: (i.People ?? []).slice(0, 12).map((p: any) => ({ id: p.Id, name: p.Name, role: p.Role || p.Type || null, hasPhoto: Boolean(p.PrimaryImageTag) })),
    };
  }

  async episodes(seriesId: string): Promise<Episode[]> {
    const userId = await this.resolveUserId();
    const res = await this.get<{ Items: any[] }>(`/Shows/${encodeURIComponent(seriesId)}/Episodes`, {
      userId,
      Fields: 'Overview',
    });
    return res.Items.map((e) => ({
      id: e.Id,
      name: e.Name,
      season: e.ParentIndexNumber ?? null,
      episode: e.IndexNumber ?? null,
      overview: e.Overview ?? null,
    }));
  }
}
