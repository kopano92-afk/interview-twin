/* Audio plumbing: one shared AudioContext (unlocked on a user tap for Safari), a mic capture
   worklet that produces 16 kHz PCM, and a PCM player whose output runs through an AnalyserNode
   so the faces can move their mouths with the real audio volume. */

type Ctor = typeof AudioContext;
let ctx: AudioContext | null = null;

export function audioContext(): AudioContext {
  if (!ctx) {
    const C: Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: Ctor }).webkitAudioContext;
    ctx = new C({ latencyHint: "interactive" });
  }
  return ctx;
}

/** Must be called from a tap/click handler: Safari only starts audio after a user gesture. */
export async function unlockAudio(): Promise<void> {
  const c = audioContext();
  if (c.state !== "running") await c.resume();
  const silent = c.createBuffer(1, 1, 22050);
  const src = c.createBufferSource();
  src.buffer = silent;
  src.connect(c.destination);
  src.start(0);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Wraps 16-bit mono PCM in a WAV container. */
export function pcmToWav(chunks: Int16Array[], sampleRate: number): Uint8Array {
  const samples = chunks.reduce((n, c) => n + c.length, 0);
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, samples * 2, true);
  let off = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++, off += 2) v.setInt16(off, c[i] ?? 0, true);
  }
  return new Uint8Array(buf);
}

export class MicCapture {
  private node: AudioWorkletNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private sink: GainNode | null = null;
  onChunk: (pcm: Int16Array, rms: number) => void = () => {};

  async start(stream: MediaStream) {
    const c = audioContext();
    await c.audioWorklet.addModule("/mic-processor.js");
    this.source = c.createMediaStreamSource(stream);
    this.node = new AudioWorkletNode(c, "mic-processor");
    this.node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; rms: number }>) => {
      this.onChunk(new Int16Array(e.data.pcm), e.data.rms);
    };
    // Worklets only run when connected to the graph; route through a muted gain so we don't hear ourselves.
    this.sink = c.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.node);
    this.node.connect(this.sink);
    this.sink.connect(c.destination);
  }

  stop() {
    this.node?.port.close();
    this.source?.disconnect();
    this.node?.disconnect();
    this.sink?.disconnect();
    this.node = null;
    this.source = null;
    this.sink = null;
  }
}

export class PcmPlayer {
  private gain: GainNode;
  readonly analyser: AnalyserNode;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private data: Uint8Array<ArrayBuffer>;
  onIdle: () => void = () => {};

  constructor() {
    const c = audioContext();
    this.gain = c.createGain();
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.5;
    this.gain.connect(this.analyser);
    this.analyser.connect(c.destination);
    this.data = new Uint8Array(new ArrayBuffer(this.analyser.fftSize));
  }

  get playing() {
    return this.sources.size > 0;
  }

  /** Queues 16-bit little-endian mono PCM for gapless playback. */
  enqueue(pcmBytes: Uint8Array, sampleRate: number) {
    const c = audioContext();
    const samples = Math.floor(pcmBytes.byteLength / 2);
    if (samples === 0) return;
    const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, samples * 2);
    const buffer = c.createBuffer(1, samples, sampleRate);
    const ch = buffer.getChannelData(0);
    for (let i = 0; i < samples; i++) ch[i] = view.getInt16(i * 2, true) / 32768;
    const src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gain);
    const startAt = Math.max(c.currentTime + 0.03, this.nextTime);
    src.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.sources.add(src);
    src.onended = () => {
      this.sources.delete(src);
      if (this.sources.size === 0) this.onIdle();
    };
  }

  /** Stops everything at once (used when the model is interrupted). */
  stop() {
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.nextTime = 0;
  }

  /** 0..1 loudness of what is playing right now, from the AnalyserNode. */
  level(): number {
    this.analyser.getByteTimeDomainData(this.data);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = ((this.data[i] ?? 128) - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.data.length);
    return Math.min(1, rms * 4.5);
  }

  /** Resolves when everything queued has finished playing. */
  waitIdle(): Promise<void> {
    if (!this.playing) return Promise.resolve();
    return new Promise((resolve) => {
      const prev = this.onIdle;
      this.onIdle = () => {
        this.onIdle = prev;
        prev();
        resolve();
      };
    });
  }
}

/** Last-resort voice if the Gemini TTS call failed in turn-based mode. */
type BrowserSpeaker = "thandi" | "sipho" | "ceo";

// Pitch and pace give each panelist a recognisable sound even on devices with one voice.
const BROWSER_STYLE: Record<BrowserSpeaker, { pitch: number; rate: number; prefer: RegExp }> = {
  thandi: { pitch: 1.12, rate: 1.03, prefer: /female|woman|samantha|karen|moira|tessa|zira|susan|serena|victoria|fiona/i },
  sipho: { pitch: 0.98, rate: 1.06, prefer: /\bmale\b|\bman\b|daniel|alex|fred|david|george|rishi|thomas|aaron/i },
  ceo: { pitch: 0.82, rate: 0.95, prefer: /\bmale\b|\bman\b|daniel|alex|fred|david|george|rishi|thomas|aaron/i },
};

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;

// Chrome loads voices after the page starts, so wait briefly for the list.
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  voicesReady ??= new Promise((resolve) => {
    const now = window.speechSynthesis.getVoices();
    if (now.length) return resolve(now);
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", done, { once: true });
    setTimeout(done, 1200);
  });
  return voicesReady;
}

function englishRank(v: SpeechSynthesisVoice): number {
  const lang = v.lang.toLowerCase();
  if (lang === "en-za") return 0;
  if (lang === "en-gb") return 1;
  if (lang.startsWith("en")) return 2;
  return 9;
}

const chosen = new Map<BrowserSpeaker, SpeechSynthesisVoice | null>();

// Gives each panelist a different English voice where the device has more than one.
async function voiceFor(speaker: BrowserSpeaker): Promise<SpeechSynthesisVoice | null> {
  if (chosen.has(speaker)) return chosen.get(speaker) ?? null;
  const english = (await loadVoices()).filter((v) => englishRank(v) < 9).sort((a, b) => englishRank(a) - englishRank(b));
  const taken = new Set([...chosen.values()].filter(Boolean).map((v) => v!.voiceURI));
  const free = english.filter((v) => !taken.has(v.voiceURI));
  const pick = free.find((v) => BROWSER_STYLE[speaker].prefer.test(v.name)) ?? free[0] ?? english[0] ?? null;
  chosen.set(speaker, pick);
  return pick;
}

export async function speakWithBrowser(text: string, speaker?: BrowserSpeaker): Promise<void> {
  if (!("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.02;
  if (speaker) {
    const style = BROWSER_STYLE[speaker];
    u.pitch = style.pitch;
    u.rate = style.rate;
    const voice = await voiceFor(speaker);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
  }
  await new Promise<void>((resolve) => {
    u.onend = () => resolve();
    u.onerror = () => resolve();
    window.speechSynthesis.speak(u);
  });
}
