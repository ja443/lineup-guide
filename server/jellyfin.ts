export interface LibraryItem {
  id: string;
  name: string;
  kind: 'Movie' | 'Series';
  year: number | null;
  rating: string | null;
  overview: string | null;
  studios: string[];
  tags: string[];
  addedAt: number | null;
  runtimeMin: number | null;
  childCount: number | null;
  hasPoster: boolean;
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
      addedAt: i.DateCreated ? Date.parse(i.DateCreated) : null,
      runtimeMin: i.RunTimeTicks ? Math.round(i.RunTimeTicks / 600_000_000) : null,
      childCount: i.ChildCount ?? null,
      hasPoster: Boolean(i.ImageTags?.Primary),
    }));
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
