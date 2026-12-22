const PACKET = 188;
const PCR_HZ = 90_000;
const PCR_WRAP = 2 ** 33;
const JUMP_S = 5; // a bigger step than this isn't playback time passing

/** Reads the clock inside an MPEG-TS stream, to compare the video's own time with real time. */
export class TsClock {
  /** Seconds of video received. */
  mediaSeconds = 0;
  /** Times the stream's clock jumped, which can make a player stall. */
  jumps = 0;
  private rest: Buffer = Buffer.alloc(0);
  private pid = -1;
  private last: number | null = null;

  push(data: Buffer) {
    const buf = this.rest.length ? Buffer.concat([this.rest, data]) : data;
    let i = 0;
    while (i + PACKET <= buf.length) {
      if (buf[i] !== 0x47) { i++; continue; }
      // Adaptation field, long enough for a PCR, with the PCR flag set.
      if (buf[i + 3] & 0x20 && buf[i + 4] >= 7 && buf[i + 5] & 0x10) {
        this.pcr(((buf[i + 1] & 0x1f) << 8) | buf[i + 2], buf.readUInt32BE(i + 6) * 2 + (buf[i + 10] >> 7));
      }
      i += PACKET;
    }
    this.rest = Buffer.from(buf.subarray(i));
  }

  private pcr(pid: number, value: number) {
    if (this.pid === -1) this.pid = pid;
    if (pid !== this.pid) return;
    if (this.last !== null) {
      const step = ((value - this.last + PCR_WRAP) % PCR_WRAP) / PCR_HZ;
      if (step <= JUMP_S) this.mediaSeconds += step;
      else this.jumps++;
    }
    this.last = value;
  }
}

/** Packets that every player ignores. They keep a waiting player's connection from timing out. */
export const NULL_PACKETS = (() => {
  const one = Buffer.alloc(PACKET, 0xff);
  one.set([0x47, 0x1f, 0xff, 0x10]);
  return Buffer.concat(Array.from({ length: 10 }, () => one));
})();
