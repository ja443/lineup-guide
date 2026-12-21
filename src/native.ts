/** Set by the Fire TV app (see firetv/), which plays full-screen video itself instead of the browser. */
interface NativeBridge { play(url: string, kind: 'ts' | 'hls', title: string): void }
declare global { interface Window { LineupNative?: NativeBridge } }

/** Fired on window by the Fire TV app when its player closes. */
export const NATIVE_PLAYER_CLOSED = 'lineup-player-closed';

export const native = window.LineupNative;

/** A 1080p Fire TV reports a 960px wide page, too small for the grid. Lay it out at 1280 instead. */
export function setTvViewport() {
  if (native) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=1280');
}
