import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type Episode, type OnDemand, type OnDemandItem } from './api';
import { Brand } from './Header';
import { Player } from './Player';
import { airingLabel } from './time';

const FILTERS = [
  { id: 'all', label: 'All titles', test: () => true },
  { id: 'movies', label: 'Movies', test: (i: OnDemandItem) => i.kind === 'Movie' },
  { id: 'series', label: 'TV Series', test: (i: OnDemandItem) => i.kind === 'Series' },
  { id: 'week', label: 'Airing this week', test: (i: OnDemandItem) => i.nextAiring !== null },
  { id: 'new', label: 'Recently added', test: (i: OnDemandItem) => i.isNew },
] as const;
const COLS = 4; // featured poster takes the first column, two rows tall

interface Props {
  channelKey: string;
  onBack: () => void;
  onPlay: (src: string, title: string) => void;
}

export function OnDemandScreen({ channelKey, onBack, onPlay }: Props) {
  const [data, setData] = useState<OnDemand | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const [index, setIndex] = useState(0);
  const [inMenu, setInMenu] = useState(false);
  const [episodes, setEpisodes] = useState<{ item: OnDemandItem; list: Episode[] } | null>(null);
  const episodeList = useRef<HTMLDivElement>(null);
  const tiles = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    api.onDemand(channelKey).then(setData, (e) => setError(String(e.message)));
  }, [channelKey]);

  const items = useMemo(() => (data?.items ?? []).filter(FILTERS.find((f) => f.id === filter)!.test), [data, filter]);
  const selected = items[Math.min(index, items.length - 1)];

  useEffect(() => { if (!inMenu && !episodes) tiles.current[index]?.focus(); }, [index, items, inMenu, episodes]);

  const open = async (item: OnDemandItem) => {
    if (item.kind === 'Movie') {
      const { url } = await api.play(item.id);
      onPlay(url, item.name);
    } else {
      setEpisodes({ item, list: await api.episodes(item.id) });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        return episodes ? setEpisodes(null) : onBack();
      }
      if (episodes) {
        const step = ({ ArrowUp: -1, ArrowDown: 1, ArrowLeft: 0, ArrowRight: 0 } as Record<string, number>)[e.key];
        if (step === undefined) return; // Enter and Tab act on the focused button as usual
        e.preventDefault();
        const buttons = [...(episodeList.current?.querySelectorAll('button') ?? [])];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        buttons[Math.max(0, Math.min(buttons.length - 1, at + step))]?.focus();
        return;
      }
      const f = FILTERS.findIndex((x) => x.id === filter);
      if (inMenu) {
        const step = ({ ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[e.key];
        if (step) { e.preventDefault(); setFilter(FILTERS[Math.max(0, Math.min(FILTERS.length - 1, f + step))].id); setIndex(0); }
        if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); setInMenu(false); }
        return;
      }
      const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -(COLS - 1), ArrowDown: COLS - 1 };
      if (e.key in moves) {
        e.preventDefault();
        if (e.key === 'ArrowLeft' && index === 0) return setInMenu(true);
        setIndex(Math.max(0, Math.min(items.length - 1, index + moves[e.key])));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, index, filter, episodes, inMenu, onBack]);

  const ch = data?.channel;
  return (
    <div className="screen ondemand">
      <aside className="od-menu">
        <Brand />
        <div className="preview small">
          <Player key={channelKey} src={api.liveUrl(channelKey)} kind="ts" muted className="preview-video" />
        </div>
        <nav>
          {FILTERS.map((f) => (
            <button key={f.id} className={`${f.id === filter ? 'active' : ''}${f.id === filter && inMenu ? ' focused' : ''}`} onClick={() => { setFilter(f.id); setIndex(0); }}>{f.label}</button>
          ))}
        </nav>
        <button className="back" onClick={onBack}>‹ Back to Guide</button>
      </aside>

      <main className="od-main">
        <header className="od-head">
          <h1 className="screen-title">On Demand</h1>
          {ch ? <span className="od-channel">{ch.number} {ch.name}</span> : null}
          <span className="hint">{data ? `${data.items.length} titles from your library` : ''}</span>
        </header>

        {error ? <p className="error">Couldn't load On Demand: {error}</p> : null}
        {data && !data.jellyfin ? <p className="error">Jellyfin isn't set up. Add JELLYFIN_URL and JELLYFIN_API_KEY.</p> : null}
        {data && data.jellyfin && items.length === 0 ? (
          <p className="empty-note">Nothing from {ch?.name} in this view. Tag items <code>channel:{ch?.name}</code> in Jellyfin to add them by hand.</p>
        ) : null}

        <div className="od-grid">
          {items.map((it, i) => (
            <button
              key={it.id}
              ref={(el) => { tiles.current[i] = el; }}
              className={`tile${i === 0 ? ' featured' : ''}${i === index && !inMenu ? ' focused' : ''}`}
              onClick={() => (i === index ? open(it) : setIndex(i))}
              onFocus={() => { setIndex(i); setInMenu(false); }}
            >
              {it.hasPoster ? <img src={api.posterUrl(it.id, i === 0 ? 900 : 500)} alt="" loading="lazy" /> : <span className="tile-title">{it.name}</span>}
              {it.nextAiring !== null ? <span className="ribbon">{airingLabel(it.nextAiring).replace(/^(?!On now)/, 'On ').toUpperCase()}</span> : it.isNew ? <span className="ribbon new">NEW</span> : null}
            </button>
          ))}
        </div>

        {selected ? (
          <footer className="od-detail">
            <div>
              <h2>{selected.name}</h2>
              <p>
                {[selected.kind, selected.year, selected.rating, selected.runtimeMin ? `${selected.runtimeMin}m` : null, selected.childCount && selected.kind === 'Series' ? `${selected.childCount} seasons` : null].filter(Boolean).join(' · ')}
                {selected.nextAiring !== null ? (selected.nextAiring <= Date.now() ? ' · On now' : ` · Next airs ${airingLabel(selected.nextAiring)}`) : ''}
              </p>
            </div>
            <button className="cta" onClick={() => open(selected)}>{selected.kind === 'Movie' ? 'Play' : 'Episodes'}</button>
          </footer>
        ) : null}
      </main>

      {episodes ? (
        <div className="episodes" role="dialog" aria-label={`${episodes.item.name} episodes`}>
          <h2>{episodes.item.name}</h2>
          <div className="ep-list" ref={episodeList}>
            {episodes.list.map((ep, i) => (
              <button key={ep.id} autoFocus={i === 0} onClick={async () => onPlay((await api.play(ep.id)).url, `${episodes.item.name}: ${ep.name}`)}>
                <span className="ep-num">S{ep.season ?? '?'} E{ep.episode ?? '?'}</span> {ep.name}
              </button>
            ))}
          </div>
          <button className="back" onClick={() => setEpisodes(null)}>‹ Back</button>
        </div>
      ) : null}
    </div>
  );
}
