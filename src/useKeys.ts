import { useEffect, useRef } from 'react';

/** Handles keys for the whole screen. The handler returns true for a key it used. */
export function useKeys(handler: (key: string) => boolean) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (latest.current(e.key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
