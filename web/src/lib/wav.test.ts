import { describe, expect, it } from "vitest";
import { encodeWav } from "./wav";

function fakeBuffer(frames: number, channels = 1, sampleRate = 16000) {
  const data = Array.from({ length: channels }, () => new Float32Array(frames));
  return { sampleRate, numberOfChannels: channels, getChannelData: (c: number) => data[c] };
}

describe("encodeWav", () => {
  it("writes a valid RIFF/WAVE header (44 bytes + 2 bytes per sample)", () => {
    const buf = new Uint8Array(encodeWav(fakeBuffer(100)));
    expect(buf.length).toBe(44 + 100 * 1 * 2);
    // RIFF, size, WAVE, fmt , 16, PCM(1), channels, rate, byte rate, block align, 16 bits
    const le16 = (o: number) => buf[o] | (buf[o + 1] << 8);
    const le32 = (o: number) => buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24);
    expect(String.fromCharCode(buf[0], buf[1], buf[2], buf[3])).toBe("RIFF");
    expect(le32(4)).toBe(buf.length - 8);
    expect(String.fromCharCode(buf[8], buf[9], buf[10], buf[11])).toBe("WAVE");
    expect(String.fromCharCode(buf[12], buf[13], buf[14], buf[15])).toBe("fmt ");
    expect(le16(16)).toBe(16); // fmt chunk size
    expect(le16(20)).toBe(1); // PCM
    expect(le16(22)).toBe(1); // channels
    expect(le32(24)).toBe(16000); // sample rate
    expect(le16(34)).toBe(16); // bits per sample
    expect(String.fromCharCode(buf[36], buf[37], buf[38], buf[39])).toBe("data");
  });

  it("writes little-endian 16-bit samples (clamped to [-1, 1])", () => {
    const ch = new Float32Array([0.5, -1.5, 1.0]);
    const buf = new Uint8Array(encodeWav({ sampleRate: 8000, numberOfChannels: 1, getChannelData: () => ch }));
    const s16 = (o: number) => {
      const v = buf[o] | (buf[o + 1] << 8);
      return v > 0x7fff ? v - 0x10000 : v;
    };
    expect(s16(44)).toBe(Math.floor(0.5 * 32767)); // setInt16 truncates toward zero
    expect(s16(46)).toBe(-32768); // -1.5 clamps to the lowest 16-bit value
    expect(s16(48)).toBe(32767);
  });

  it("interleaves multi-channel samples", () => {
    const l = new Float32Array([1.0, -1.0]);
    const r = new Float32Array([0.0, 0.0]);
    const buf = new Uint8Array(encodeWav({ sampleRate: 8000, numberOfChannels: 2, getChannelData: (c: number) => (c === 0 ? l : r) }));
    const s16 = (o: number) => {
      const v = buf[o] | (buf[o + 1] << 8);
      return v > 0x7fff ? v - 0x10000 : v;
    };
    expect([s16(44), s16(46), s16(48), s16(50)]).toEqual([32767, 0, -32768, 0]);
  });
});
