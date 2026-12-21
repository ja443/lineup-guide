import type { Response } from 'express';

const REPLAY_MS = 10_000; // recent video a new viewer gets at once, so playback starts with a cushion
const REPLAY_BYTES = 32 * 1024 * 1024;
const LINGER_MS = 10_000; // how long the last channel stays open with nobody watching
const MAX_BACKLOG = 32 * 1024 * 1024; // a viewer this far behind is dropped, and reconnects
const PACKET = 188; // MPEG-TS packet size

interface Stream {
  abort: AbortController;
  contentType: string;
  recent: Array<{ at: number; data: Buffer }>;
  recentBytes: number;
  /** Bytes received before recent[0], to find where a packet starts. */
  dropped: number;
  viewers: Set<Response>;
  linger?: ReturnType<typeof setTimeout>;
}

/**
 * Shares one upstream connection per channel. Going from the preview to full screen, or back,
 * then continues the running stream instead of making Dispatcharr and ErsatzTV start it again.
 */
export class LiveHub {
  private streams = new Map<string, Promise<Stream>>();
  private lingering: string | null = null;

  /** Sends a channel to a viewer until it disconnects. fresh skips the recent video, for retries. */
  async watch(key: string, url: string, res: Response, fresh = false): Promise<void> {
    let gone = false;
    res.on('close', () => { gone = true; });
    const pending = this.streams.get(key) ?? this.open(key, url);
    let stream: Stream;
    try {
      stream = await pending;
    } catch (e) {
      if (!gone) res.status(502).json({ error: String((e as Error).message) });
      return;
    }
    if (gone) {
      if (stream.viewers.size === 0) this.leave(key, stream);
      return;
    }
    clearTimeout(stream.linger);
    if (this.lingering === key) this.lingering = null;

    res.status(200).setHeader('Content-Type', stream.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.flushHeaders();
    if (!fresh && stream.recent.length) {
      const all = Buffer.concat(stream.recent.map((c) => c.data));
      res.write(all.subarray((PACKET - (stream.dropped % PACKET)) % PACKET));
    }
    stream.viewers.add(res);
    res.on('close', () => {
      stream.viewers.delete(res);
      if (stream.viewers.size === 0) this.leave(key, stream);
    });
  }

  private open(key: string, url: string): Promise<Stream> {
    const abort = new AbortController();
    const opening = (async () => {
      const up = await fetch(url, { signal: abort.signal, redirect: 'follow' });
      if (!up.ok || !up.body) {
        abort.abort();
        throw new Error(`Channel stream → HTTP ${up.status}`);
      }
      const stream: Stream = {
        abort, contentType: up.headers.get('content-type') ?? 'video/mp2t',
        recent: [], recentBytes: 0, dropped: 0, viewers: new Set(),
      };
      void this.pump(key, stream, up.body);
      return stream;
    })();
    this.streams.set(key, opening);
    opening.catch(() => this.streams.delete(key));
    return opening;
  }

  private async pump(key: string, stream: Stream, body: ReadableStream<Uint8Array>) {
    try {
      for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
        const data = Buffer.from(bytes);
        const now = Date.now();
        stream.recent.push({ at: now, data });
        stream.recentBytes += data.length;
        while (stream.recent.length > 1 && (stream.recent[0].at < now - REPLAY_MS || stream.recentBytes > REPLAY_BYTES)) {
          const old = stream.recent.shift()!.data.length;
          stream.recentBytes -= old;
          stream.dropped += old;
        }
        for (const res of stream.viewers) {
          if (res.writableLength > MAX_BACKLOG) res.destroy();
          else res.write(data);
        }
      }
    } catch (e) {
      if (!stream.abort.signal.aborted) console.warn('[live]', key, String((e as Error).message));
    }
    this.close(key, stream);
  }

  /** Nobody is watching: keep this channel for a moment, but never more than one. */
  private leave(key: string, stream: Stream) {
    if (stream.abort.signal.aborted) return;
    const previous = this.lingering;
    this.lingering = key;
    if (previous && previous !== key) void this.streams.get(previous)?.then((s) => { if (s.viewers.size === 0) this.close(previous, s); }, () => {});
    clearTimeout(stream.linger);
    stream.linger = setTimeout(() => this.close(key, stream), LINGER_MS);
  }

  private close(key: string, stream: Stream) {
    clearTimeout(stream.linger);
    if (this.lingering === key) this.lingering = null;
    // Removed first, so a viewer who reconnects gets a new stream.
    this.streams.delete(key);
    stream.abort.abort();
    for (const res of stream.viewers) res.end();
  }
}
