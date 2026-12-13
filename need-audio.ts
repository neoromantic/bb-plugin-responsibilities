const processor = `
class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(Math.round(sampleRate / 50));
    this.index = 0;
    this.port.onmessage = ({data}) => {
      this.turn = data;
      this.index = 0;
    };
  }
  process(inputs) {
    const input = inputs[0][0];
    if (this.turn && input) {
      for (const sample of input) {
        this.frame[this.index++] = sample;
        if (this.index === this.frame.length) {
          this.port.postMessage({turn:this.turn, frame:this.frame});
          this.index = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor("need-mic", Mic);
`;

export class Phrase {
  private frames: Float32Array[] = [];
  private quiet = 0;
  private voiced = 0;
  private started = false;

  push(frame: Float32Array) {
    let power = 0;
    for (const sample of frame) power += sample * sample;
    const loud = Math.sqrt(power / frame.length) >= (this.started ? 0.009 : 0.016);
    this.frames.push(frame);
    this.quiet = loud ? 0 : this.quiet + 1;
    if (loud) this.voiced++;
    if (!this.started) {
      if (this.frames.length > 12) this.frames.shift();
      if (this.quiet > 2) this.voiced = 0;
      if (this.voiced >= 3) this.started = true;
    }
    if (this.frames.length >= 1000) return "long";
    if (!this.started || this.quiet < 40) return null;
    if (this.voiced < 8) return "noise";
    const samples = new Float32Array(this.frames.length * frame.length);
    this.frames.forEach((part, i) => samples.set(part, i * frame.length));
    return samples;
  }
}

async function encode(samples: Float32Array<ArrayBuffer>, rate: number) {
  const ctx = new OfflineAudioContext(1, Math.ceil((samples.length * 16000) / rate), 16000);
  const source = ctx.createBufferSource();
  source.buffer = ctx.createBuffer(1, samples.length, rate);
  source.buffer.copyToChannel(samples, 0);
  source.connect(ctx.destination);
  source.start();
  const data = (await ctx.startRendering()).getChannelData(0);
  const pcm = new DataView(new ArrayBuffer(data.length * 2));
  for (let i = 0; i < data.length; i++)
    pcm.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, data[i]!)) * 32767), true);
  const bytes = new Uint8Array(pcm.buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

export class VoiceAudio {
  private context = new AudioContext();
  private stream?: MediaStream;
  private mic?: AudioWorkletNode;
  private turn = 0;
  private controller = new AbortController();
  readonly signal = this.controller.signal;

  async open(interrupted: () => void) {
    const ctx = this.context;
    const resume = ctx.resume();
    const url = URL.createObjectURL(new Blob([processor], { type: "text/javascript" }));
    try {
      await Promise.all([ctx.audioWorklet.addModule(url), resume]);
    } finally {
      URL.revokeObjectURL(url);
    }
    this.signal.throwIfAborted();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.signal.aborted) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    this.stream = stream;
    this.track.enabled = false;
    this.track.onended = interrupted;
    ctx.onstatechange = () => {
      if (ctx.state !== "running") interrupted();
    };
    this.mic = new AudioWorkletNode(ctx, "need-mic", { numberOfOutputs: 0 });
    this.mic.onprocessorerror = interrupted;
    ctx.createMediaStreamSource(stream).connect(this.mic);
  }
  private get track() {
    return this.stream!.getAudioTracks()[0]!;
  }

  async play(encoded: string) {
    this.signal.throwIfAborted();
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    const buffer = await this.context.decodeAudioData(bytes.buffer);
    this.signal.throwIfAborted();
    const source = this.context.createBufferSource();
    const padded = this.context.createBuffer(
      1,
      buffer.length + Math.round(buffer.sampleRate * 0.35),
      buffer.sampleRate,
    );
    padded.copyToChannel(buffer.getChannelData(0), 0);
    source.buffer = padded;
    source.connect(this.context.destination);
    await new Promise<void>((resolve, reject) => {
      const abort = () => reject(this.signal.reason);
      this.signal.addEventListener("abort", abort, { once: true });
      source.onended = () => {
        this.signal.removeEventListener("abort", abort);
        resolve();
      };
      source.start();
    });
  }

  async listen() {
    this.signal.throwIfAborted();
    const ctx = this.context;
    const tone = ctx.createOscillator();
    const volume = ctx.createGain();
    tone.frequency.value = 710;
    volume.gain.setValueAtTime(0, ctx.currentTime);
    volume.gain.linearRampToValueAtTime(0.08, ctx.currentTime + 0.01);
    volume.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.1);
    tone.connect(volume).connect(ctx.destination);
    tone.start();
    await new Promise<void>((resolve) => {
      tone.onended = () => resolve();
      tone.stop(ctx.currentTime + 0.16);
    });
    this.signal.throwIfAborted();
    const turn = ++this.turn;
    const port = this.mic!.port;
    const phrase = new Phrase();
    const pending = Promise.withResolvers<Float32Array<ArrayBuffer> | "long" | "noise" | "quiet">();
    const abort = () => pending.reject(this.signal.reason);
    const timer = window.setTimeout(() => pending.resolve("quiet"), 25000);
    this.signal.addEventListener("abort", abort, { once: true });
    this.track.enabled = true;
    port.onmessage = ({ data }) => {
      if (data.turn !== turn) return;
      const result = phrase.push(data.frame);
      if (result) pending.resolve(result);
    };
    port.postMessage(turn);
    const data = await pending.promise.finally(() => {
      clearTimeout(timer);
      this.signal.removeEventListener("abort", abort);
      port.onmessage = null;
      if (!this.signal.aborted) port.postMessage(0);
      this.track.enabled = false;
    });
    return typeof data === "string"
      ? { issue: data }
      : { pcm: await encode(data, this.context.sampleRate) };
  }

  close() {
    if (this.signal.aborted) return;
    this.controller.abort();
    this.context.onstatechange = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.mic?.disconnect();
    this.mic?.port.close();
    void this.context.close();
  }
}
