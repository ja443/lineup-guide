import { useEffect, useState } from 'react';
import { Guide } from './Guide';
import { OnDemandScreen } from './OnDemand';
import { NATIVE_PLAYER_CLOSED, native } from './native';
import { Player } from './Player';

export type Screen =
  | { name: 'guide' }
  | { name: 'ondemand'; key: string }
  | { name: 'watch'; src: string; kind: 'ts' | 'hls'; title: string; back: Screen };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'guide' });
  // Guide focus survives trips to On Demand and the player.
  const [guideFocus, setGuideFocus] = useState<{ row: number; time: number | null }>({ row: 0, time: null });

  useEffect(() => {
    if (screen.name !== 'watch') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); setScreen(screen.back); }
    };
    const onClosed = () => setScreen(screen.back);
    window.addEventListener('keydown', onKey);
    window.addEventListener(NATIVE_PLAYER_CLOSED, onClosed);
    native?.play(screen.src, screen.kind, screen.title);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(NATIVE_PLAYER_CLOSED, onClosed);
    };
  }, [screen]);

  if (screen.name === 'ondemand') {
    return <OnDemandScreen channelKey={screen.key} onBack={() => setScreen({ name: 'guide' })} onPlay={(src, title) => setScreen({ name: 'watch', src, kind: 'hls', title, back: screen })} />;
  }
  if (screen.name === 'watch') {
    if (native) return <div className="watch" />;
    return (
      <div className="watch">
        <Player src={screen.src} kind={screen.kind} controls className="watch-video" />
        <button className="watch-back" onClick={() => setScreen(screen.back)}>‹ Back</button>
      </div>
    );
  }
  return (
    <Guide
      focus={guideFocus}
      onFocusChange={setGuideFocus}
      onOpenChannel={(key) => setScreen({ name: 'ondemand', key })}
      onWatch={(src, title) => setScreen({ name: 'watch', src, kind: 'ts', title, back: { name: 'guide' } })}
    />
  );
}
