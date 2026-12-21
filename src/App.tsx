import { useCallback, useEffect, useState } from 'react';
import { Details, type DetailsState } from './Details';
import { Guide } from './Guide';
import { NATIVE_PLAYER_CLOSED, native } from './native';
import { OnDemandScreen, type OnDemandState } from './OnDemand';
import { Player } from './Player';
import { Search, type SearchState } from './Search';
import { useKeys } from './useKeys';

/** `state` is where a screen keeps its focus, so that it is still there after coming back. */
type Screen =
  | { name: 'guide' }
  | { name: 'search'; state: SearchState }
  | { name: 'ondemand'; key: string; state: OnDemandState }
  | { name: 'details'; id: string; channelKey: string | null; state: DetailsState }
  | { name: 'watch'; src: string; kind: 'ts' | 'hls'; title: string };

export function App() {
  const [stack, setStack] = useState<Screen[]>([{ name: 'guide' }]);
  // Guide focus survives trips to other screens.
  const [guideFocus, setGuideFocus] = useState<{ row: number; time: number | null }>({ row: 0, time: null });
  const [searchState] = useState<SearchState>({});

  const push = useCallback((s: Screen) => setStack((all) => [...all, s]), []);
  const back = useCallback(() => setStack((all) => (all.length > 1 ? all.slice(0, -1) : all)), []);
  const openItem = useCallback((id: string, channelKey: string | null) => push({ name: 'details', id, channelKey, state: {} }), [push]);
  const openChannel = useCallback((key: string) => push({ name: 'ondemand', key, state: {} }), [push]);
  const watchLive = useCallback((src: string, title: string) => push({ name: 'watch', src, kind: 'ts', title }), [push]);
  const watchTitle = useCallback((src: string, title: string) => push({ name: 'watch', src, kind: 'hls', title }), [push]);
  const openSearch = useCallback(() => push({ name: 'search', state: searchState }), [push, searchState]);

  const screen = stack[stack.length - 1];
  switch (screen.name) {
    case 'guide':
      return <Guide focus={guideFocus} onFocusChange={setGuideFocus} onOpenChannel={openChannel} onWatch={watchLive} onOpenItem={openItem} onSearch={openSearch} />;
    case 'search':
      return <Search state={screen.state} onBack={back} onOpenItem={openItem} />;
    case 'ondemand':
      return <OnDemandScreen channelKey={screen.key} state={screen.state} onBack={back} onOpenItem={openItem} />;
    case 'details':
      return <Details key={screen.id} id={screen.id} channelKey={screen.channelKey} state={screen.state} onBack={back} onOpenItem={openItem} onPlay={watchTitle} onWatchLive={watchLive} />;
    case 'watch':
      return <Watch src={screen.src} kind={screen.kind} title={screen.title} onBack={back} />;
  }
}

function Watch({ src, kind, title, onBack }: { src: string; kind: 'ts' | 'hls'; title: string; onBack: () => void }) {
  useKeys((key) => {
    if (key !== 'Escape' && key !== 'Backspace') return false;
    onBack();
    return true;
  });
  useEffect(() => {
    if (!native) return;
    window.addEventListener(NATIVE_PLAYER_CLOSED, onBack);
    native.play(src, kind, title);
    return () => window.removeEventListener(NATIVE_PLAYER_CLOSED, onBack);
  }, [src, kind, title, onBack]);

  if (native) return <div className="watch" />;
  return (
    <div className="watch">
      <Player src={src} kind={kind} controls className="watch-video" />
      <button className="watch-back" onClick={onBack}>‹ Back</button>
    </div>
  );
}
