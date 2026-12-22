import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import mpegts from 'mpegts.js';

interface Props {
  src: string;
  /** "ts" for live MPEG-TS from the M3U, "hls" for Jellyfin playback. */
  kind: 'ts' | 'hls';
  muted?: boolean;
  controls?: boolean;
  className?: string;
}

/** Live tuning: a couple of seconds of buffer beats a low-latency stream that keeps stalling. */
const LIVE_CONFIG: Partial<mpegts.Config> = {
  enableWorker: true,
  enableStashBuffer: true,
  stashInitialSize: 1024 * 1024,
  lazyLoad: false,
  liveBufferLatencyChasing: false,
  liveSync: false,
  autoCleanupSourceBuffer: true,
  autoCleanupMaxBackwardDuration: 60,
  autoCleanupMinBackwardDuration: 30,
};
const START_BUFFER_S = 4; // seconds buffered before live playback starts
const STALL_RETRY_MS = 15_000; // reconnect if stuck buffering this long
const START_TIMEOUT_MS = 60_000; // the server keeps trying a channel for 45 seconds
const MAX_RETRIES = 5;

/** False while the page is in the background (another tab, or the Fire TV home screen). */
function usePageVisible() {
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visible;
}

type Status = 'loading' | 'playing' | 'retrying' | 'failed';

export function Player({ src, kind, muted = false, controls = false, className }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [attempt, setAttempt] = useState(0);

  // Muted previews let go of the stream and the video decoder when nobody can see them.
  const active = usePageVisible() || !muted;

  useEffect(() => setAttempt(0), [src, kind, active]);

  useEffect(() => {
    const video = ref.current;
    if (!video || !active) return;
    let disposed = false;
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    setStatus(attempt === 0 ? 'loading' : 'retrying');

    const retry = () => {
      if (disposed) return;
      disposed = true;
      if (attempt + 1 >= MAX_RETRIES) return setStatus('failed');
      setStatus('retrying');
      setTimeout(() => setAttempt((a) => a + 1), Math.min(1000 * 2 ** attempt, 8000));
    };
    const onWaiting = () => { clearTimeout(stallTimer); stallTimer = setTimeout(retry, STALL_RETRY_MS); };
    const onPlaying = () => { clearTimeout(stallTimer); setStatus('playing'); };
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('stalled', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('timeupdate', onPlaying);

    let cleanup = () => {};
    if (kind === 'hls') {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src;
      } else if (Hls.isSupported()) {
        const hls = new Hls();
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) setStatus('failed'); });
        cleanup = () => hls.destroy();
      }
      video.play().catch(() => {});
    } else if (mpegts.isSupported()) {
      const url = new URL(src, location.href);
      if (attempt > 0) url.searchParams.set('fresh', '1'); // don't replay whatever it got stuck on
      const p = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: url.href }, LIVE_CONFIG);
      p.on(mpegts.Events.ERROR, (type, detail) => { console.warn('[live]', type, detail); retry(); });
      p.attachMediaElement(video);
      p.load();
      // Start once a little is buffered, then keep near (not at) the live edge.
      const onProgress = () => {
        const b = video.buffered;
        if (b.length && b.end(b.length - 1) - video.currentTime >= START_BUFFER_S && video.paused) video.play().catch(() => {});
      };
      video.addEventListener('progress', onProgress);
      stallTimer = setTimeout(retry, START_TIMEOUT_MS); // never started at all
      cleanup = () => {
        video.removeEventListener('progress', onProgress);
        try { p.pause(); p.unload(); p.detachMediaElement(); p.destroy(); } catch { /* already torn down */ }
      };
    } else {
      video.src = src;
      video.play().catch(() => {});
    }

    return () => {
      disposed = true;
      clearTimeout(stallTimer);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('stalled', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('timeupdate', onPlaying);
      cleanup();
      video.removeAttribute('src');
      video.load();
    };
  }, [src, kind, attempt, active]);

  const label = status === 'failed' ? 'No signal' : status === 'retrying' ? 'Reconnecting…' : kind === 'ts' && status === 'loading' ? 'Tuning…' : null;
  return (
    <>
      <video ref={ref} className={className} muted={muted} controls={controls} playsInline onError={() => setStatus('failed')} />
      {label ? <div className="no-signal">{label}</div> : null}
    </>
  );
}
