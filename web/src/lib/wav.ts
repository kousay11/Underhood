// Encode a decoded AudioBuffer (any source format the browser can decode — WebM/Opus
// from MediaRecorder included) to 16-bit PCM WAV. The backend's allow-list (AUDIO_EXT)
// accepts .wav and librosa decodes it; it cannot decode .webm (libsndfile has no
// Matroska support), so the wizard always uploads WAV recordings.

export interface AudioBufferLike {
  sampleRate: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export function encodeWav(buf: AudioBufferLike): ArrayBuffer {
  const { sampleRate, numberOfChannels } = buf;
  const frames = buf.getChannelData(0).length;
  const dataLen = frames * numberOfChannels * 2;
  const out = new ArrayBuffer(44 + dataLen);
  const v = new DataView(out);
  const ws = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ws(0, "RIFF");
  v.setUint32(4, 36 + dataLen, true);
  ws(8, "WAVE");
  ws(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, numberOfChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * numberOfChannels * 2, true); // byte rate
  v.setUint16(32, numberOfChannels * 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  ws(36, "data");
  v.setUint32(40, dataLen, true);
  const chans: Float32Array[] = [];
  for (let c = 0; c < numberOfChannels; c++) chans.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < numberOfChannels; c++) {
      const s = Math.max(-1, Math.min(1, chans[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  return out;
}
