// Court Room -> Dictate with Gemini live: turns the microphone into 16 kHz 16-bit mono PCM and
// hands it over in ~100 ms pieces. Served from the app's own origin (CSP: script-src 'self').
const TARGET_RATE = 16000;
const PIECE_SAMPLES = 1600; // 100 ms at 16 kHz

class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.position = 0; // where the next output sample falls in the input, carried between blocks
    this.piece = new Int16Array(PIECE_SAMPLES);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (!channel) return true;
    // Average the input samples each output sample covers (a simple low-pass), then clip.
    while (this.position < channel.length) {
      const start = Math.floor(this.position);
      const end = Math.min(channel.length, Math.max(start + 1, Math.floor(this.position + this.ratio)));
      let sum = 0;
      for (let index = start; index < end; index += 1) sum += channel[index];
      const value = Math.max(-1, Math.min(1, sum / (end - start)));
      this.piece[this.filled] = value < 0 ? value * 0x8000 : value * 0x7fff;
      this.filled += 1;
      if (this.filled === PIECE_SAMPLES) {
        this.port.postMessage(this.piece.buffer, [this.piece.buffer]);
        this.piece = new Int16Array(PIECE_SAMPLES);
        this.filled = 0;
      }
      this.position += this.ratio;
    }
    this.position -= channel.length;
    return true;
  }
}

registerProcessor("pcm-worklet", PcmWorklet);
