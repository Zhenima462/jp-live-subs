class CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.batch = new Float32Array(2048);
    this.used = 0;
    this.port.onmessage = () => this.flush();
  }

  flush() {
    if (this.used === 0) return;
    const out = this.batch.slice(0, this.used);
    this.used = 0;
    this.port.postMessage(out, [out.buffer]);
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0 || !channels[0]) {
      return true;
    }

    const frames = channels[0].length;
    const count = channels.length;
    for (let i = 0; i < frames; i++) {
      let sum = 0;
      for (let c = 0; c < count; c++) sum += channels[c][i];
      this.batch[this.used++] = sum / count;
      if (this.used === this.batch.length) this.flush();
    }
    return true;
  }
}

registerProcessor("capture-processor", CaptureProcessor);
