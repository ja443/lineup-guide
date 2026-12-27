const PACKET = 188;
const PTS_HZ = 90_000;
const PTS_WRAP = 2 ** 33;
const JUMP_S = 5; // a bigger step than this between pictures isn't playback time passing
const MIN_SEGMENT_S = 2; // short segments, so a channel starts soon after it is tuned
const MAX_SEGMENT_S = 12; // cut without a keyframe when none is recognised for this long
const READY_S = 6; // video needed before a player can start without stalling at once
const LISTED_S = 30; // how much of the recent past a playlist offers
const KEPT_S = 60; // segments stay available for a while after leaving the playlist
const MAX_BYTES = 128 * 1024 * 1024;

const VIDEO_TYPES = new Set([0x01, 0x02, 0x10, 0x1b, 0x24]); // MPEG-1/2, MPEG-4, H.264, HEVC

interface Segment {
  seq: number;
  seconds: number;
  /** The stream's clock restarted here, for example between two shows. */
  discontinuity: boolean;
  data: Buffer;
}

/**
 * Cuts a running MPEG-TS stream into HLS segments without re-encoding, for players such as Roku's
 * that can't play an endless stream.
 */
export class Segmenter {
  private rest: Buffer = Buffer.alloc(0);
  private pat: Buffer | null = null;
  private pmt: Buffer | null = null;
  private pmtPid = -1;
  /** The stream that decides where to cut: video, or the first one there is for a radio channel. */
  private pid = -1;
  private pidType = 0;

  private parts: Buffer[] | null = null; // null until the first keyframe
  private startPts = 0;
  private lastPts = 0;
  private step = 0; // time between the last two pictures
  private jumped = true;

  private segments: Segment[] = [];
  private bytes = 0;
  private target = 0;
  private waiting: Array<() => void> = [];

  /** firstSeq has to go up each time a channel is reopened, or a player would ignore the new segments. */
  constructor(private nextSeq = Math.floor(Date.now() / 1000)) {}

  push(data: Buffer) {
    const buf = this.rest.length ? Buffer.concat([this.rest, data]) : data;
    let i = 0;
    let from = 0; // start of the packets not yet added to the current segment
    const flush = (to: number) => {
      if (this.parts && to > from) this.parts.push(Buffer.from(buf.subarray(from, to)));
      from = to;
    };
    while (i + PACKET <= buf.length) {
      if (buf[i] !== 0x47) { // lost sync: drop bytes up to the next packet
        flush(i);
        from = ++i;
        continue;
      }
      const packet = buf.subarray(i, i + PACKET);
      if (packet[1] & 0x40) {
        const pid = ((packet[1] & 0x1f) << 8) | packet[2];
        if (pid === 0) this.readPat(packet);
        else if (pid === this.pmtPid) this.readPmt(packet);
        else if (pid === this.pid && this.startsSegment(packet)) {
          flush(i);
          this.cut();
        }
      }
      i += PACKET;
    }
    flush(i);
    this.rest = Buffer.from(buf.subarray(i));
  }

  /** Resolves once there is enough video to start playing. */
  async ready(signal: AbortSignal): Promise<void> {
    while (!this.isReady) {
      signal.throwIfAborted();
      await new Promise<void>((resolve) => {
        const done = () => { signal.removeEventListener('abort', done); resolve(); };
        signal.addEventListener('abort', done);
        this.waiting.push(done);
      });
    }
  }

  private get isReady() {
    return this.segments.length >= 2 && this.segments.reduce((sum, s) => sum + s.seconds, 0) >= READY_S;
  }

  playlist(segmentUrl: (seq: number) => string): string {
    const listed = this.recent(LISTED_S);
    this.target = Math.max(this.target, ...listed.map((s) => Math.ceil(s.seconds)));
    // Counted from the discontinuities that are still kept, which is all a player can compare with.
    return [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      `#EXT-X-TARGETDURATION:${this.target}`,
      `#EXT-X-MEDIA-SEQUENCE:${listed[0]?.seq ?? this.nextSeq}`,
      `#EXT-X-DISCONTINUITY-SEQUENCE:${this.discontinuitiesBefore(listed[0])}`,
      ...listed.flatMap((s, i) => [
        ...(s.discontinuity && i > 0 ? ['#EXT-X-DISCONTINUITY'] : []),
        `#EXTINF:${s.seconds.toFixed(3)},`,
        segmentUrl(s.seq),
      ]),
      '',
    ].join('\n');
  }

  segment(seq: number): Buffer | undefined {
    return this.segments.find((s) => s.seq === seq)?.data;
  }

  private forgottenDiscontinuities = 0;
  private discontinuitiesBefore(first: Segment | undefined) {
    // One at the head of the playlist isn't written there, so it counts as already passed.
    return this.forgottenDiscontinuities + this.segments.filter((s) => first && s.seq <= first.seq && s.discontinuity).length;
  }

  private recent(seconds: number): Segment[] {
    let total = 0;
    let i = this.segments.length;
    while (i > 0 && total < seconds) total += this.segments[--i].seconds;
    return this.segments.slice(i);
  }

  private startsSegment(packet: Buffer): boolean {
    const payload = payloadOf(packet);
    const pts = readPts(payload);
    if (pts === null) return false;
    const key = !VIDEO_TYPES.has(this.pidType) || isKeyframe(packet, payload, this.pidType);
    if (!this.parts) {
      if (!key) return false;
      this.startPts = this.lastPts = pts;
      return true;
    }
    // Pictures can arrive slightly out of order, so a small step back is normal.
    const step = ((pts - this.lastPts + PTS_WRAP * 1.5) % PTS_WRAP) - PTS_WRAP / 2;
    const jump = Math.abs(step) > JUMP_S * PTS_HZ;
    if (!jump) {
      const soFar = (pts - this.startPts + PTS_WRAP) % PTS_WRAP;
      if (step > 0) { this.step = step; this.lastPts = pts; }
      if (soFar > PTS_WRAP / 2 || soFar < (key ? MIN_SEGMENT_S : MAX_SEGMENT_S) * PTS_HZ) return false;
      this.lastPts = pts;
      this.step = 0;
    }
    this.pending = { pts, jump };
    return true;
  }
  private pending: { pts: number; jump: boolean } | null = null;

  /** Closes the current segment, if any, and starts the next one with the tables a decoder needs. */
  private cut() {
    if (this.parts && this.pending) {
      const { pts, jump } = this.pending;
      const seconds = (((this.lastPts - this.startPts + PTS_WRAP) % PTS_WRAP) + (jump ? this.step : 0)) / PTS_HZ;
      this.add({ seq: this.nextSeq++, seconds: Math.max(seconds, 0.04), discontinuity: this.jumped, data: Buffer.concat(this.parts) });
      this.jumped = jump;
      this.startPts = this.lastPts = pts;
      this.step = 0;
    }
    this.pending = null;
    this.parts = [this.pat, this.pmt].filter((p) => p !== null);
  }

  private add(segment: Segment) {
    this.segments.push(segment);
    this.bytes += segment.data.length;
    const keep = Math.max(this.recent(KEPT_S).length, 3);
    while (this.segments.length > keep || (this.bytes > MAX_BYTES && this.segments.length > 3)) {
      const old = this.segments.shift()!;
      this.bytes -= old.data.length;
      if (old.discontinuity) this.forgottenDiscontinuities++;
    }
    if (this.isReady) this.waiting.splice(0).forEach((done) => done());
  }

  private readPat(packet: Buffer) {
    const s = sectionOf(packet, 0x00);
    if (!s) return;
    this.pat = Buffer.from(packet);
    for (let i = 8; i + 4 <= s.length; i += 4) {
      if (s.readUInt16BE(i) === 0) continue; // the network table, not a programme
      this.pmtPid = s.readUInt16BE(i + 2) & 0x1fff;
      return;
    }
  }

  private readPmt(packet: Buffer) {
    const s = sectionOf(packet, 0x02);
    if (!s || s.length < 12) return;
    this.pmt = Buffer.from(packet);
    const streams: Array<{ type: number; pid: number }> = [];
    for (let i = 12 + (s.readUInt16BE(10) & 0x0fff); i + 5 <= s.length; i += 5 + (s.readUInt16BE(i + 3) & 0x0fff)) {
      streams.push({ type: s[i], pid: s.readUInt16BE(i + 1) & 0x1fff });
    }
    const lead = streams.find((x) => VIDEO_TYPES.has(x.type)) ?? streams[0];
    if (lead) { this.pid = lead.pid; this.pidType = lead.type; }
  }
}

function payloadOf(packet: Buffer): Buffer {
  if (!(packet[3] & 0x10)) return packet.subarray(PACKET);
  return packet.subarray(packet[3] & 0x20 ? Math.min(5 + packet[4], PACKET) : 4);
}

/** The table in a packet, without its checksum. Tables longer than one packet lose their tail. */
function sectionOf(packet: Buffer, tableId: number): Buffer | null {
  const payload = payloadOf(packet);
  const at = 1 + (payload[0] ?? PACKET);
  if (at + 3 > payload.length || payload[at] !== tableId) return null;
  return payload.subarray(at, at + 3 + (payload.readUInt16BE(at + 1) & 0x0fff) - 4);
}

/** The presentation time at the start of a PES packet. */
function readPts(p: Buffer): number | null {
  if (p.length < 14 || p[0] !== 0 || p[1] !== 0 || p[2] !== 1 || !(p[7] & 0x80)) return null;
  return ((p[9] >> 1) & 0x07) * 2 ** 30 + (((p[10] << 7) | (p[11] >> 1)) * 2 ** 15) + ((p[12] << 7) | (p[13] >> 1));
}

/** By the stream's own flag, or by the headers that come with a keyframe. */
function isKeyframe(packet: Buffer, payload: Buffer, type: number): boolean {
  if (packet[3] & 0x20 && packet[4] > 0 && packet[5] & 0x40) return true;
  for (let i = 9 + payload[8]; i + 3 < payload.length; i++) {
    if (payload[i] !== 0 || payload[i + 1] !== 0 || payload[i + 2] !== 1) continue;
    const b = payload[i + 3];
    if (type === 0x1b && [5, 7].includes(b & 0x1f)) return true;
    if (type === 0x24 && [19, 20, 21, 32, 33].includes((b >> 1) & 0x3f)) return true;
    if (type <= 0x02 && b === 0xb3) return true;
  }
  return false;
}
