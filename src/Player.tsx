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

export function Player({ src, kind, muted = false, controls = false, className }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    setFailed(false);
    const fail = () => setFailed(true);
    let cleanup = () => {};
    if (kind === 'hls') {
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = src;
      } else if (Hls.isSupported()) {
        const hls = new Hls();
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) fail(); });
        cleanup = () => hls.destroy();
      }
    } else if (mpegts.isSupported()) {
      const p = mpegts.createPlayer({ type: 'mpegts', isLive: true, url: new URL(src, location.href).href }, { enableStashBuffer: false, liveBufferLatencyChasing: true });
      p.on(mpegts.Events.ERROR, fail);
      p.attachMediaElement(video);
      p.load();
      cleanup = () => { p.pause(); p.unload(); p.detachMediaElement(); p.destroy(); };
    } else {
      video.src = src;
    }
    video.play().catch(() => {});
    return () => { cleanup(); video.removeAttribute('src'); video.load(); };
  }, [src, kind]);

  return (
    <>
      <video ref={ref} className={className} muted={muted} controls={controls} playsInline autoPlay onError={() => setFailed(true)} />
      {failed ? <div className="no-signal">No signal</div> : null}
    </>
  );
}

