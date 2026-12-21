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
