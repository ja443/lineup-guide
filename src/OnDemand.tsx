import { useEffect, useMemo, useRef, useState } from 'react';
import { api, type OnDemand, type OnDemandItem } from './api';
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

type Filter = (typeof FILTERS)[number]['id'];
export interface OnDemandState { filter?: Filter; index?: number }

interface Props {
  channelKey: string;
  tuned: string | null;
  state: OnDemandState;
  onBack: () => void;
  onOpenItem: (id: string) => void;
}

export function OnDemandScreen({ channelKey, tuned, state, onBack, onOpenItem }: Props) {
  const [data, setData] = useState<OnDemand | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>(state.filter ?? 'all');
  const [index, setIndex] = useState(state.index ?? 0);
  const [inMenu, setInMenu] = useState(false);
  Object.assign(state, { filter, index });
  const tiles = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    api.onDemand(channelKey).then(setData, (e) => setError(String(e.message)));
  }, [channelKey]);

  const items = useMemo(() => (data?.items ?? []).filter(FILTERS.find((f) => f.id === filter)!.test), [data, filter]);
  const selected = items[Math.min(index, items.length - 1)];

  useEffect(() => { if (!inMenu) tiles.current[index]?.focus(); }, [index, items, inMenu]);

  const open = (item: OnDemandItem) => onOpenItem(item.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        return onBack();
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
  }, [items, index, filter, inMenu, onBack]);

  const ch = data?.channel;
  return (
    <div className="screen ondemand">
      <aside className="od-menu">
        <Brand />
        <div className="preview small">
          {tuned ? <Player key={tuned} src={api.liveUrl(tuned)} kind="ts" muted className="preview-video" /> : null}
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
          <p className="empty-note">Nothing from {ch?.name} in this view. Name a Jellyfin collection “{ch?.name}”, or tag items <code>channel:{ch?.name}</code>, to add them.</p>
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
            <button className="cta" onClick={() => open(selected)}>Details</button>
          </footer>
        ) : null}
      </main>
    </div>
  );
}
