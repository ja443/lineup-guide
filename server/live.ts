import type { Response } from 'express';
import { NULL_PACKETS, TsClock } from './tsclock.js';

const REPLAY_MS = 10_000; // recent video a new viewer gets at once, so playback starts with a cushion
const REPLAY_BYTES = 32 * 1024 * 1024;
const LINGER_MS = 10_000; // how long a channel stays open with nobody watching
const MAX_BACKLOG = 32 * 1024 * 1024; // a viewer this far behind is dropped, and reconnects
const PACKET = 188; // MPEG-TS packet size

export interface HubOptions {
  /** How long to keep trying a channel that Dispatcharr is not ready to start. */
  startTimeoutMs?: number;
  retryMs?: number;
  /** After this long without video, a viewer gets filler packets so its player keeps waiting. */
  fillerAfterMs?: number;
}

interface Channel {
  key: string;
  abort: AbortController;
  /** Set once the upstream has answered. */
  started: boolean;
  viewers: Set<Response>;
  recent: Array<{ at: number; data: Buffer }>;
  recentBytes: number;
  /** Bytes received before recent[0], to find where a packet starts. */
  dropped: number;
  linger?: ReturnType<typeof setTimeout>;
  filler?: ReturnType<typeof setInterval>;
  // Measurements, for status() and the log.
  openedAt: number;
  tries: number;
  firstByteAt: number | null;
  lastByteAt: number;
  longestGapMs: number;
  bytes: number;
  clock: TsClock;
}

/**
 * Shares one upstream connection per channel. Going from the preview to full screen, or back,
 * then continues the running stream instead of making Dispatcharr and ErsatzTV start it again.
 */
export class LiveHub {
  private channels = new Map<string, Channel>();
  private readonly startTimeoutMs: number;
  private readonly retryMs: number;
  private readonly fillerAfterMs: number;

  constructor({ startTimeoutMs = 45_000, retryMs = 1000, fillerAfterMs = 3000 }: HubOptions = {}) {
    this.startTimeoutMs = startTimeoutMs;
    this.retryMs = retryMs;
    this.fillerAfterMs = fillerAfterMs;
  }

  /** Sends a channel to a viewer until it disconnects. fresh skips the recent video, for retries. */
  watch(key: string, url: string, res: Response, fresh = false): void {
    const channel = this.channels.get(key) ?? this.open(key, url);
    clearTimeout(channel.linger);
    channel.viewers.add(res);
    res.on('close', () => {
      channel.viewers.delete(res);
      if (channel.viewers.size === 0) this.idle(channel);
    });
    if (channel.started && !fresh && channel.recent.length) {
      const all = Buffer.concat(channel.recent.map((c) => c.data));
      this.send(res, all.subarray((PACKET - (channel.dropped % PACKET)) % PACKET));
    }
  }

  /** How each open channel is doing. speed below 1 means the video arrives slower than it plays. */
  status() {
    return [...this.channels.values()].map((c) => ({ channel: c.key, viewers: c.viewers.size, ...measure(c) }));
  }

  private open(key: string, url: string): Channel {
    // A channel nobody watches must not use up a stream that this one may need.
    for (const other of this.channels.values()) if (other.viewers.size === 0) this.close(other);
    const now = Date.now();
    const channel: Channel = {
      key, abort: new AbortController(), started: false, viewers: new Set(), recent: [], recentBytes: 0, dropped: 0,
      openedAt: now, tries: 0, firstByteAt: null, lastByteAt: now, longestGapMs: 0, bytes: 0, clock: new TsClock(),
    };
    this.channels.set(key, channel);
    channel.filler = setInterval(() => {
      if (Date.now() - channel.lastByteAt >= this.fillerAfterMs && channel.bytes % PACKET === 0) {
        for (const res of channel.viewers) this.send(res, NULL_PACKETS);
      }
    }, this.fillerAfterMs);
    void this.run(channel, url);
    return channel;
  }

  private async run(channel: Channel, url: string) {
    const { signal } = channel.abort;
    let problem = '';
    try {
      const up = await this.connect(channel, url);
      channel.started = true;
      for await (const bytes of up as unknown as AsyncIterable<Uint8Array>) this.receive(channel, Buffer.from(bytes));
      problem = 'the stream ended';
    } catch (e) {
      problem = String((e as Error).message);
    }
    if (!signal.aborted) this.close(channel, problem);
  }

  /** Dispatcharr answers 5xx while a channel is stopping or every stream is taken, so those are tried again. */
  private async connect(channel: Channel, url: string): Promise<ReadableStream<Uint8Array>> {
    const { signal } = channel.abort;
    for (;;) {
      channel.tries++;
      let problem: string;
      try {
        const up = await fetch(url, { signal, redirect: 'follow' });
        if (up.ok && up.body) return up.body;
        await up.body?.cancel();
        problem = `HTTP ${up.status}`;
        if (up.status < 500) throw new GaveUp(problem);
      } catch (e) {
        if (signal.aborted || e instanceof GaveUp) throw e;
        problem = String((e as Error).message);
        const cause = (e as Error).cause as Error | undefined;
        if (cause?.message) problem += ` (${cause.message})`;
      }
      if (Date.now() - channel.openedAt >= this.startTimeoutMs) throw new GaveUp(problem);
      await new Promise((r) => setTimeout(r, this.retryMs));
      signal.throwIfAborted();
    }
  }

  private receive(channel: Channel, data: Buffer) {
    const now = Date.now();
    if (channel.firstByteAt === null) channel.firstByteAt = now;
    else channel.longestGapMs = Math.max(channel.longestGapMs, now - channel.lastByteAt);
    channel.lastByteAt = now;
    channel.bytes += data.length;
    channel.clock.push(data);
    channel.recent.push({ at: now, data });
    channel.recentBytes += data.length;
    while (channel.recent.length > 1 && (channel.recent[0].at < now - REPLAY_MS || channel.recentBytes > REPLAY_BYTES)) {
      const old = channel.recent.shift()!.data.length;
      channel.recentBytes -= old;
      channel.dropped += old;
    }
    for (const res of channel.viewers) {
      if (res.writableLength > MAX_BACKLOG) res.destroy();
      else this.send(res, data);
    }
  }

  private send(res: Response, data: Buffer) {
    if (!res.headersSent) res.status(200).set({ 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
    res.write(data);
  }

  /** Nobody is watching. Keep the channel for a moment in case they come straight back. */
  private idle(channel: Channel) {
    if (channel.abort.signal.aborted) return;
    clearTimeout(channel.linger);
    channel.linger = setTimeout(() => this.close(channel), LINGER_MS);
  }

  private close(channel: Channel, problem?: string) {
    if (channel.abort.signal.aborted) return;
    clearTimeout(channel.linger);
    clearInterval(channel.filler);
    // Removed first, so a viewer who reconnects gets a new stream.
    this.channels.delete(channel.key);
    channel.abort.abort();
    for (const res of channel.viewers) {
      if (res.headersSent) res.end();
      else res.status(502).json({ error: `Channel didn't start: ${problem}` });
    }
    const m = measure(channel);
    console.log(`[live] ${channel.key}: ` + (channel.firstByteAt === null
      ? `no video after ${m.startSeconds}s and ${m.tries} tries`
      : `started in ${m.startSeconds}s (${m.tries} tries), open ${m.openSeconds}s, speed ${m.speed ?? '?'}x, ${m.mbps} Mbit/s, longest gap ${m.longestGapSeconds}s, ${m.clockJumps} clock jumps`)
      + (problem ? `; ${problem}` : ''));
  }
}

class GaveUp extends Error {}

function measure(c: Channel) {
  const tenths = (ms: number) => Math.round(ms / 100) / 10;
  const open = c.firstByteAt === null ? 0 : (Math.max(c.lastByteAt, c.abort.signal.aborted ? 0 : Date.now()) - c.firstByteAt) / 1000;
  return {
    tries: c.tries,
    startSeconds: tenths((c.firstByteAt ?? Date.now()) - c.openedAt),
    openSeconds: Math.round(open),
    speed: open >= 5 && c.clock.mediaSeconds > 0 ? Math.round((c.clock.mediaSeconds / open) * 100) / 100 : null,
    mbps: open >= 1 ? Math.round((c.bytes * 8) / open / 100_000) / 10 : null,
    longestGapSeconds: tenths(c.longestGapMs),
    clockJumps: c.clock.jumps,
  };
}
