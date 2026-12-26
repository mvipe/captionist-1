/**
 * Noise removal on the user's own computer (RNNoise, a small neural network).
 *
 * The previous "AI cleaning" was an equaliser and a volume boost: it made the
 * hiss louder too. This separates voice from traffic, fans, hiss and crowd.
 * Nothing is uploaded and there is no per-minute cost.
 */
const RATE = 48000;

export async function cleanAudio(file: Blob, onProgress?: (p: number) => void): Promise<AudioBuffer> {
  const { Rnnoise } = await import('@shiguredo/rnnoise-wasm');
  const ac = new OfflineAudioContext(1, RATE, RATE);
  const src = await ac.decodeAudioData(await file.arrayBuffer());
  const n = src.length;
  const mono = new Float32Array(n);
  for (let c = 0; c < src.numberOfChannels; c++) { const d = src.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += d[i] / src.numberOfChannels; }

  const rn = await Rnnoise.load();
  const st = rn.createDenoiseState();
  const F = rn.frameSize, frame = new Float32Array(F), out = new Float32Array(n);
  try {
    let gate = 0;
    for (let i = 0, k = 0; i < n + 2 * F; i += F, k++) {
      for (let j = 0; j < F; j++) frame[j] = (mono[i + j] || 0) * 32768;
      const voice = st.processFrame(frame);
      // Ease the gaps between sentences down instead of chopping them off.
      gate += ((voice > 0.35 ? 1 : 0.35) - gate) * (voice > 0.35 ? 0.6 : 0.04);
      // The network answers two frames (20 ms) late; writing them back keeps lips in sync.
      for (let j = 0; j < F; j++) { const at = i + j - 2 * F; if (at >= 0 && at < n) out[at] = (frame[j] / 32768) * gate; }
      if (k % 400 === 0) { onProgress?.(Math.min(0.95, i / n)); await new Promise((r) => setTimeout(r, 0)); }
    }
  } finally { st.destroy(); }

  // Even out the level, then set a normal loudness.
  const off = new OfflineAudioContext(1, n, RATE);
  const buf = off.createBuffer(1, n, RATE); buf.copyToChannel(out, 0);
  const s = off.createBufferSource(); s.buffer = buf;
  const hp = off.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 75;
  const pr = off.createBiquadFilter(); pr.type = 'peaking'; pr.frequency.value = 3200; pr.gain.value = 2.5; pr.Q.value = 0.9;
  s.connect(hp); hp.connect(pr); pr.connect(off.destination); s.start();
  const done = await off.startRendering();
  const d = done.getChannelData(0);
  let sum = 0, cnt = 0, peak = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; if (a > 0.01) { sum += a * a; cnt++; } }
  const rms = Math.sqrt(sum / Math.max(1, cnt));
  const g = Math.min(0.97 / Math.max(0.001, peak) * 1.6, 0.14 / Math.max(0.001, rms), 8);
  for (let i = 0; i < n; i++) { const x = d[i] * g; d[i] = Math.abs(x) < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((Math.abs(x) - 0.8) / 0.18)); }
  onProgress?.(1);
  return done;
}

/** 16-bit WAV of an AudioBuffer, for playing the cleaned track in the editor. */
export function audioBufferToWav(b: AudioBuffer): Blob {
  const d = b.getChannelData(0), pcm = new Int16Array(d.length);
  for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-1, Math.min(1, d[i])) * 0x7fff;
  const h = new DataView(new ArrayBuffer(44));
  const s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) h.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); s(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, b.sampleRate, true); h.setUint32(28, b.sampleRate * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); s(36, 'data'); h.setUint32(40, pcm.byteLength, true);
  return new Blob([h, pcm], { type: 'audio/wav' });
}

/** Real waveform peaks (0..1), `perSec` values per second. */
export async function waveform(file: Blob, perSec = 50): Promise<Float32Array> {
  const ac = new OfflineAudioContext(1, 8000, 8000);
  const b = await ac.decodeAudioData(await file.arrayBuffer());
  const d = b.getChannelData(0), step = 8000 / perSec, out = new Float32Array(Math.ceil(d.length / step));
  let top = 0.01;
  for (let i = 0; i < out.length; i++) { let m = 0; for (let j = Math.floor(i * step), e = Math.min(d.length, j + step); j < e; j++) { const a = Math.abs(d[j]); if (a > m) m = a; } out[i] = m; if (m > top) top = m; }
  for (let i = 0; i < out.length; i++) out[i] /= top;
  return out;
}
