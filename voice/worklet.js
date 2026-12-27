// voice/worklet.js: runs on the phone's audio thread. Turns the microphone's sound into what the
// speech service wants: 16,000 samples a second, 16-bit, in pieces of 0.08 seconds.
const RATE = 16000;
const PIECE = 1280; // samples in one piece = 0.08 s, the size Deepgram asks for

class MicToPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / RATE; // how many microphone samples make one of ours (usually 3)
    this.sum = 0;
    this.count = 0;
    this.next = this.step;
    this.seen = 0;
    this.piece = new Int16Array(PIECE);
    this.filled = 0;
    this.loud = 0;
  }

  process(inputs) {
    const mic = inputs[0] && inputs[0][0];
    if (!mic) return true;
    for (let i = 0; i < mic.length; i++) {
      // Average the samples that fall in one of ours (dropping them instead would hiss).
      this.sum += mic[i];
      this.count += 1;
      this.seen += 1;
      if (this.seen < this.next) continue;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.next += this.step;
      this.piece[this.filled++] = v * 32767;
      this.loud += v * v;
      if (this.filled === PIECE) {
        this.port.postMessage({ pcm: this.piece.buffer, level: Math.sqrt(this.loud / PIECE) }, [this.piece.buffer]);
        this.piece = new Int16Array(PIECE);
        this.filled = 0;
        this.loud = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic-to-pcm', MicToPcm);
