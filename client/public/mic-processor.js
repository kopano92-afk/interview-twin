// AudioWorklet: takes mic audio at the device rate, downsamples to 16 kHz mono 16-bit PCM,
// and posts ~100 ms chunks plus a loudness level back to the main thread.
class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetRate = 16000;
    this.ratio = sampleRate / this.targetRate;
    this.buffer = new Int16Array(1600);
    this.filled = 0;
    this.pos = 0; // fractional read position carried between blocks
    this.sumSq = 0;
    this.count = 0;
  }
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;
    const ch = input[0];
    for (let i = 0; i < ch.length; i++) {
      this.sumSq += ch[i] * ch[i];
      this.count++;
    }
    // Simple linear-interpolation resampler.
    while (this.pos < ch.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = ch[i];
      const b = i + 1 < ch.length ? ch[i + 1] : a;
      let s = a + (b - a) * frac;
      s = Math.max(-1, Math.min(1, s));
      this.buffer[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.filled === this.buffer.length) {
        const rms = Math.sqrt(this.sumSq / Math.max(1, this.count));
        this.port.postMessage({ pcm: this.buffer.buffer, rms }, [this.buffer.buffer]);
        this.buffer = new Int16Array(1600);
        this.filled = 0;
        this.sumSq = 0;
        this.count = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= ch.length;
    return true;
  }
}
registerProcessor("mic-processor", MicProcessor);
