import { useCallback, useEffect, useState } from 'react';
import { api, type ChannelList } from './api';
import { Details, type DetailsState } from './Details';
import { Guide, type GuideFocus } from './Guide';
import { NATIVE_PLAYER_CLOSED, native, type PlayerClosed } from './native';
import { OnDemandScreen, type OnDemandState } from './OnDemand';
import { Player } from './Player';
import { Search, type SearchState } from './Search';
import { useKeys } from './useKeys';

/** `state` is where a screen keeps its focus, so that it is still there after coming back. */
type Screen =
  | { name: 'guide' }
  | { name: 'search'; state: SearchState }
  | { name: 'ondemand'; key: string; state: OnDemandState }
  | { name: 'details'; id: string; state: DetailsState }
  | { name: 'watch'; src: string; kind: 'ts' | 'hls'; title: string };

function readTuned(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem('tunedByList') ?? '{}');
  } catch {
    return {};
  }
}

export function App() {
  const [stack, setStack] = useState<Screen[]>([{ name: 'guide' }]);
  const [lists, setLists] = useState<ChannelList[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.lists().then(setLists, (e) => setError(String(e.message))); }, []);

  const [listId, setListId] = useState<string | null>(() => localStorage.getItem('list'));
  const list = lists?.find((l) => l.id === listId) ?? lists?.[0];
  const openList = useCallback((id: string) => { localStorage.setItem('list', id); setListId(id); }, []);

  // Guide focus survives trips to other screens. Each list has its own.
  const [guideFocus, setGuideFocus] = useState<Record<string, GuideFocus>>({});
  const [searchState] = useState<SearchState>({});

  // The one live channel in the corner of every screen. Playing just one keeps the source from doing extra work.
  // Each list remembers its own. Tuning a channel in the other list, from a title's showings, also switches to that list.
  const [tunedByList, setTunedByList] = useState(readTuned);
  const tuned = (list && tunedByList[list.id]) ?? null;
  const tune = useCallback((key: string) => {
    const id = key.slice(0, key.indexOf(':'));
    setTunedByList((all) => ({ ...all, [id]: key }));
    openList(id);
  }, [openList]);
  useEffect(() => localStorage.setItem('tunedByList', JSON.stringify(tunedByList)), [tunedByList]);

  const push = useCallback((s: Screen) => setStack((all) => [...all, s]), []);
  const back = useCallback(() => setStack((all) => (all.length > 1 ? all.slice(0, -1) : all)), []);
  const openItem = useCallback((id: string) => push({ name: 'details', id, state: {} }), [push]);
  const openChannel = useCallback((key: string) => push({ name: 'ondemand', key, state: {} }), [push]);
  const watchLive = useCallback((key: string, title: string) => { tune(key); push({ name: 'watch', src: api.liveUrl(key), kind: 'ts', title }); }, [push, tune]);
  const watchTitle = useCallback((src: string, title: string) => push({ name: 'watch', src, kind: 'hls', title }), [push]);
  const nativeClosed = useCallback(({ channel, item }: PlayerClosed) => {
    if (channel) tune(channel);
    back();
    if (item) openItem(item);
  }, [tune, back, openItem]);
  const openSearch = useCallback(() => push({ name: 'search', state: searchState }), [push, searchState]);

  if (!list) return <div className="screen">{error ? <p className="error">Couldn't load the guide: {error}</p> : <p className="empty-note">Loading guide…</p>}</div>;

  const screen = stack[stack.length - 1];
  switch (screen.name) {
    case 'guide':
      return <Guide key={list.id} lists={lists!} list={list} onList={openList} tuned={tuned} onTune={tune} focus={guideFocus[list.id] ?? { row: 0, time: null }} onFocusChange={(f) => setGuideFocus((all) => ({ ...all, [list.id]: f }))} onOpenChannel={openChannel} onWatch={watchLive} onOpenItem={openItem} onSearch={openSearch} />;
    case 'search':
      return <Search state={screen.state} onBack={back} onOpenItem={openItem} />;
    case 'ondemand':
      return <OnDemandScreen channelKey={screen.key} tuned={tuned} state={screen.state} onBack={back} onOpenItem={openItem} />;
    case 'details':
      return <Details key={screen.id} id={screen.id} tuned={tuned} state={screen.state} onBack={back} onOpenItem={openItem} onPlay={watchTitle} onWatchLive={watchLive} />;
    case 'watch':
      return <Watch src={screen.src} kind={screen.kind} title={screen.title} onBack={back} onNativeClosed={nativeClosed} />;
  }
}

function Watch({ src, kind, title, onBack, onNativeClosed }: { src: string; kind: 'ts' | 'hls'; title: string; onBack: () => void; onNativeClosed: (closed: PlayerClosed) => void }) {
  useKeys((key) => {
    if (key !== 'Escape' && key !== 'Backspace') return false;
    onBack();
    return true;
  });
  useEffect(() => {
    if (!native) return;
    // Older versions of the app send an event without details.
    const onClosed = (e: Event) => onNativeClosed((e as CustomEvent<PlayerClosed | undefined>).detail ?? {});
    window.addEventListener(NATIVE_PLAYER_CLOSED, onClosed);
    native.play(src, kind, title);
    return () => window.removeEventListener(NATIVE_PLAYER_CLOSED, onClosed);
  }, [src, kind, title, onNativeClosed]);

  if (native) return <div className="watch" />;
  return (
    <div className="watch">
      <Player src={src} kind={kind} controls className="watch-video" />
      <button className="watch-back" onClick={onBack}>‹ Back</button>
    </div>
  );
}
