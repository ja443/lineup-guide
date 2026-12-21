import { useEffect, useRef, useState } from 'react';
import { api, type SearchItem } from './api';
import { Brand, Tabs } from './Header';
import { useKeys } from './useKeys';

const KEYS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];
const KEY_COLS = 6;
const ACTIONS = ['Space', 'Delete', 'Clear'] as const;
const KINDS = [{ id: '', label: 'All' }, { id: 'Movie', label: 'Movies' }, { id: 'Series', label: 'TV Series' }] as const;
const COLS = 5;
const TYPING_DELAY = 250;

/** Rows on the left, top to bottom: letters and digits, then actions, then kinds. */
const PAD: string[][] = [
  ...Array.from({ length: KEYS.length / KEY_COLS }, (_, r) => KEYS.slice(r * KEY_COLS, (r + 1) * KEY_COLS)),
  [...ACTIONS],
  KINDS.map((k) => k.label),
];

type Area = 'tabs' | 'pad' | 'results';
export interface SearchState { query?: string; kind?: string; area?: Area; pad?: { r: number; c: number }; index?: number; items?: SearchItem[]; total?: number }

interface Props {
  state: SearchState;
  onBack: () => void;
  onOpenItem: (id: string, channelKey: string | null) => void;
}

export function Search({ state, onBack, onOpenItem }: Props) {
  const [query, setQuery] = useState(state.query ?? '');
  const [kind, setKind] = useState(state.kind ?? '');
  const [area, setArea] = useState<Area>(state.area ?? 'pad');
  const [pad, setPad] = useState(state.pad ?? { r: 0, c: 0 });
  const [index, setIndex] = useState(state.index ?? 0);
  const [items, setItems] = useState<SearchItem[]>(state.items ?? []);
  const [total, setTotal] = useState<number | null>(state.total ?? null);
  const [problem, setProblem] = useState<string | null>(null);
  Object.assign(state, { query, kind, area, pad, index, items, total: total ?? undefined });
  const tiles = useRef<Array<HTMLButtonElement | null>>([]);
  const loaded = useRef(state.total !== undefined ? `${kind}|${query}` : null);
  const loadingMore = useRef(false);

  // A new query or kind starts over from the first result.
  useEffect(() => {
    const wanted = `${kind}|${query}`;
    if (loaded.current === wanted) return;
    let current = true;
    const t = setTimeout(() => {
      api.search(query, kind, 0).then((r) => {
        if (!current) return;
        loaded.current = wanted;
        setItems(r.items); setTotal(r.total); setIndex(0);
        setProblem(r.jellyfin ? null : "Jellyfin isn't set up. Add JELLYFIN_URL and JELLYFIN_API_KEY.");
      }, (e) => { if (current) setProblem(`Couldn't search: ${e.message}`); });
    }, loaded.current === null ? 0 : TYPING_DELAY);
    return () => { current = false; clearTimeout(t); };
  }, [query, kind]);

  // Load more before the selection reaches the end.
  useEffect(() => {
    if (total === null || items.length >= total || index < items.length - COLS * 4 || loadingMore.current) return;
    const wanted = `${kind}|${query}`;
    if (loaded.current !== wanted) return;
    loadingMore.current = true;
    api.search(query, kind, items.length)
      .then((r) => { if (loaded.current === wanted) setItems((all) => [...all, ...r.items]); }, () => {})
      .finally(() => { loadingMore.current = false; });
  }, [index, items, total, query, kind]);

  useEffect(() => { if (area === 'results') tiles.current[index]?.scrollIntoView({ block: 'nearest' }); }, [index, area, items.length]);

  const press = (label: string) => {
    const k = KINDS.find((x) => x.label === label);
    if (k) setKind(k.id);
    else if (label === 'Space') setQuery((q) => (q && !q.endsWith(' ') ? `${q} ` : q));
    else if (label === 'Delete') setQuery((q) => q.slice(0, -1));
    else if (label === 'Clear') setQuery('');
    else setQuery((q) => q + label.toLowerCase());
  };

  useKeys((key) => {
    if (key === 'Escape') { onBack(); return true; }
    if (key === 'Backspace') { if (query) setQuery(query.slice(0, -1)); else onBack(); return true; }
    if (key.length === 1) { // a real keyboard
      if (key === ' ') press('Space'); else setQuery(query + key);
      return true;
    }
    if (area === 'tabs') {
      if (key === 'ArrowLeft') onBack();
      else if (key === 'ArrowDown' || key === 'Enter') setArea('pad');
      return key.startsWith('Arrow') || key === 'Enter';
    }
    if (area === 'pad') {
      const { r, c } = pad;
      const go = (nr: number) => setPad({ r: nr, c: Math.min(PAD[nr].length - 1, Math.floor((c * PAD[nr].length) / PAD[r].length)) });
      switch (key) {
        case 'ArrowUp': if (r === 0) setArea('tabs'); else go(r - 1); return true;
        case 'ArrowDown': if (r < PAD.length - 1) go(r + 1); return true;
        case 'ArrowLeft': if (c > 0) setPad({ r, c: c - 1 }); return true;
        case 'ArrowRight': if (c < PAD[r].length - 1) setPad({ r, c: c + 1 }); else if (items.length) setArea('results'); return true;
        case 'Enter': press(PAD[r][c]); return true;
      }
      return false;
    }
    const jump = (to: number) => setIndex(Math.max(0, Math.min(items.length - 1, to)));
    switch (key) {
      case 'ArrowLeft': if (index % COLS === 0) setArea('pad'); else jump(index - 1); return true;
      case 'ArrowRight': jump(index + 1); return true;
      case 'ArrowUp': if (index < COLS) setArea('tabs'); else jump(index - COLS); return true;
      case 'ArrowDown': jump(index + COLS); return true;
      case 'PageUp': case 'MediaRewind': jump(index - COLS * 2); return true;
      case 'PageDown': case 'MediaFastForward': jump(index + COLS * 2); return true;
      case 'Enter': if (items[index]) onOpenItem(items[index].id, null); return true;
    }
    return false;
  });

  return (
    <div className="screen search">
      <header className="guide-top">
        <Brand />
        <Tabs active="search" focused={area === 'tabs'} onGuide={onBack} onSearch={() => setArea('pad')} />
        <div className="hint">{total === null ? '' : `${total} ${total === 1 ? 'title' : 'titles'}${query || kind ? '' : ' in your library'}`}</div>
      </header>

      <div className="search-body">
        <aside className="search-pad">
          <div className="search-query" role="textbox" aria-label="Search">{query || <span>Search titles</span>}<i /></div>
          {PAD.map((labels, r) => (
            <div className={`pad-row${labels.length < KEY_COLS ? ' wide' : ''}`} key={r}>
              {labels.map((label, c) => (
                <button
                  key={label}
                  className={`${area === 'pad' && pad.r === r && pad.c === c ? 'focused' : ''}${KINDS.find((k) => k.id === kind)?.label === label ? ' active' : ''}`}
                  onClick={() => { setArea('pad'); setPad({ r, c }); press(label); }}
                >{label}</button>
              ))}
            </div>
          ))}
        </aside>

        <main className="search-results">
          {problem ? <p className="error">{problem}</p> : null}
          {total === 0 && !problem ? <p className="empty-note">Nothing in your library matches “{query.trim()}”.</p> : null}
          {items.map((it, i) => (
            <button
              key={it.id}
              ref={(el) => { tiles.current[i] = el; }}
              className={`result${area === 'results' && i === index ? ' focused' : ''}`}
              onClick={() => { setArea('results'); setIndex(i); onOpenItem(it.id, null); }}
            >
              <span className="result-poster">{it.hasPoster ? <img src={api.posterUrl(it.id, 360)} alt="" loading="lazy" /> : <span className="tile-title">{it.name}</span>}</span>
              <span className="result-name">{it.name}</span>
              <span className="result-year">{[it.year, it.kind === 'Series' ? 'Series' : 'Movie'].filter(Boolean).join(' · ')}</span>
            </button>
          ))}
        </main>
      </div>
    </div>
  );
}
