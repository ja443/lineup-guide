import { useEffect, useState } from 'react';
import { clock } from './time';

export function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function Brand() {
  const now = useNow();
  return (
    <div className="brand">
      <span className="brand-name">LINEUP</span>
      <span className="brand-clock">| {clock(now)}</span>
    </div>
  );
}

/** Guide / Search, at the top of both screens. */
export function Tabs({ active, focused, onGuide, onSearch }: { active: 'guide' | 'search'; focused: boolean; onGuide: () => void; onSearch: () => void }) {
  const tab = (id: 'guide' | 'search', label: string, onClick: () => void) => (
    <button className={`tab${id === active ? ' active' : ''}${id === active && focused ? ' focused' : ''}`} aria-current={id === active ? 'page' : undefined} onClick={onClick}>{label}</button>
  );
  return <nav className="tabs">{tab('guide', 'Guide', onGuide)}{tab('search', 'Search', onSearch)}</nav>;
}
