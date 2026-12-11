export function pcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, i) => {
    const value = Math.max(
      -1,
      Math.min(1, Number.isFinite(sample) ? sample : 0),
    );
    view.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  });
  return bytes;
}
export function bytesToBase64(bytes: Uint8Array): string {
  let text = "";
  for (let start = 0; start < bytes.length; start += 8192)
    text += String.fromCharCode(...bytes.subarray(start, start + 8192));
  return btoa(text);
}
export function decodePcm16(base64: string): Float32Array<ArrayBuffer> {
  const text = atob(base64);
  if (text.length % 2) throw new Error("Invalid PCM audio");
  const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Float32Array.from(
    { length: bytes.length / 2 },
    (_, i) => view.getInt16(i * 2, true) / 32768,
  );
}

/** Owns all audio resources for one explicitly started conversation. */
export class LiveAudio {
  private context: AudioContext;
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private capture: AudioWorkletNode | null = null;
  private silence: GainNode | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private nextPlayback = 0;
  private flush: {
    id: number;
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  private flushId = 0;
  private disposed = false;
  private inputVersion = 0;
  private moduleReady: Promise<void> | null = null;
  constructor(private onPlaybackIdle: () => void) {
    try {
      this.context = new AudioContext({ sampleRate: 16000 });
    } catch {
      this.context = new AudioContext();
    }
  }
  get hasMicrophone() {
    return !!this.stream;
  }
  get sampleRate() {
    return this.context.sampleRate;
  }
  get playing() {
    return this.sources.size > 0;
  }
  async prepareMicrophone() {
    const version = ++this.inputVersion;
    await this.context.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.disposed || version !== this.inputVersion) {
      stream.getTracks().forEach((t) => t.stop());
      throw new DOMException("Conversation stopped", "AbortError");
    }
    this.stream = stream;
    this.moduleReady ??= this.context.audioWorklet.addModule(
      "/voice-capture-worklet.js",
    );
    await this.moduleReady;
    if (this.disposed || version !== this.inputVersion) {
      this.stopMicrophone();
      throw new DOMException("Conversation stopped", "AbortError");
    }
  }
  startStreaming(onSamples: (samples: Float32Array) => void) {
    if (!this.stream || this.disposed)
      throw new Error("Microphone is not ready");
    this.source = this.context.createMediaStreamSource(this.stream);
    this.capture = new AudioWorkletNode(this.context, "recall-voice-capture");
    this.silence = this.context.createGain();
    this.silence.gain.value = 0;
    this.capture.port.onmessage = (event) => {
      if (event.data?.type === "flushed") {
        if (this.flush && this.flush.id === event.data.id) {
          const pending = this.flush;
          this.flush = null;
          clearTimeout(pending.timer);
          pending.resolve();
        }
        return;
      }
      if (!this.disposed && this.stream && event.data instanceof ArrayBuffer)
        onSamples(new Float32Array(event.data));
    };
    this.source.connect(this.capture);
    this.capture.connect(this.silence);
    this.silence.connect(this.context.destination);
  }
  async flushMicrophone() {
    if (!this.capture) return;
    if (this.flush) throw new Error("Microphone is already being finalized");
    const id = ++this.flushId;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.flush = null;
        reject(
          new Error(
            "The microphone did not finish sending its last audio samples. Please retry.",
          ),
        );
      }, 1500);
      this.flush = { id, resolve, reject, timer };
      this.capture!.port.postMessage({ type: "flush", id });
    });
  }
  stopMicrophone() {
    if (this.flush) {
      const pending = this.flush;
      this.flush = null;
      clearTimeout(pending.timer);
      pending.reject(new DOMException("Conversation stopped", "AbortError"));
    }

    this.inputVersion++;
    if (this.capture) {
      this.capture.port.onmessage = null;
      this.capture.disconnect();
      this.capture.port.close();
    }
    this.source?.disconnect();
    this.silence?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.capture = null;
    this.source = null;
    this.silence = null;
    this.stream = null;
  }
  play(base64: string, mimeType = "audio/pcm;rate=24000") {
    if (this.disposed) return;
    const samples = decodePcm16(base64);
    if (!samples.length) return;
    const rate = Number(/rate=(\d+)/.exec(mimeType)?.[1] ?? 24000);
    if (!Number.isFinite(rate) || rate < 8000 || rate > 48000) return;
    const buffer = this.context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.connect(this.context.destination);
    const start = Math.max(this.context.currentTime + 0.025, this.nextPlayback);
    this.nextPlayback = start + buffer.duration;
    this.sources.add(node);
    node.onended = () => {
      this.sources.delete(node);
      node.disconnect();
      if (!this.sources.size) this.onPlaybackIdle();
    };
    node.start(start);
  }
  interrupt() {
    for (const source of this.sources) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* already ended */
      }
      source.disconnect();
    }
    this.sources.clear();
    this.nextPlayback = 0;
  }
  close() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMicrophone();
    this.interrupt();
    if (this.context.state !== "closed")
      void this.context.close().catch(() => {});
  }
}
