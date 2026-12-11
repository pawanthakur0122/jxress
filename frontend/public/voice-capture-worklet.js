// Stream every captured sample, including the unfinished last batch on submission.
class ReCallVoiceCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(640);
    this.offset = 0;
    this.paused = false;
    this.port.onmessage = (event) => {
      if (event.data?.type !== "flush") return;
      this.paused = true;
      if (this.offset) {
        const tail = this.samples.slice(0, this.offset);
        this.port.postMessage(tail.buffer, [tail.buffer]);
        this.offset = 0;
      }
      this.port.postMessage({ type: "flushed", id: event.data.id });
    };
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input || this.paused) return true;
    for (const sample of input) {
      this.samples[this.offset++] = sample;
      if (this.offset === this.samples.length) {
        this.port.postMessage(this.samples.buffer, [this.samples.buffer]);
        this.samples = new Float32Array(640);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("recall-voice-capture", ReCallVoiceCapture);
