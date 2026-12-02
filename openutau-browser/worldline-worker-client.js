/* Promise-based main-thread client for the Worldline DSP worker. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.VBSWorldlineWorkerClient = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  class WorldlineWorkerClient {
    constructor(url = "openutau-browser/worldline-worker.js?v=20261130-04") {
      if (typeof Worker !== "function") throw new Error("Web Worker is not supported.");
      this.worker = new Worker(url);
      this.nextId = 1;
      this.pending = new Map();
      this.worker.onmessage = event => {
        const message = event.data || {};
        const task = this.pending.get(message.id);
        if (!task) return;
        this.pending.delete(message.id);
        if (!message.ok) {
          task.reject(new Error(message.error || "Worldline worker failed."));
        } else if (message.type === "analysis") {
          const result = message.result;
          task.resolve({
            frames: result.frames, bins: result.bins, sampleRate: result.sampleRate,
            hopSize: result.hopSize, fftSize: result.fftSize,
            f0: new Float64Array(result.f0),
            spectralEnvelope: new Float64Array(result.spectralEnvelope),
            aperiodicity: new Float64Array(result.aperiodicity)
          });
        } else if (message.type === "pcm") {
          task.resolve(new Float64Array(message.pcm));
        } else {
          task.reject(new Error("Unknown Worldline worker response."));
        }
      };
      this.worker.onerror = event => {
        const error = new Error(event.message || "Worldline worker crashed.");
        for (const task of this.pending.values()) task.reject(error);
        this.pending.clear();
      };
    }
    request(type, payload, transfer = []) {
      const id = this.nextId++;
      return new Promise((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        try {
          this.worker.postMessage({ id, type, ...payload }, transfer);
        } catch (error) {
          this.pending.delete(id);
          reject(error);
        }
      });
    }
    analyze(samples, config = {}) {
      if (!(samples instanceof Float32Array) || !samples.length) {
        return Promise.reject(new TypeError("samples must be a non-empty Float32Array."));
      }
      const copy = new Float32Array(samples);
      return this.request("analyze", { samples: copy.buffer, config }, [copy.buffer]);
    }
    synthesize(features, curves = {}) {
      if (!features || !(features.f0 instanceof Float64Array) ||
          !(features.spectralEnvelope instanceof Float64Array) ||
          !(features.aperiodicity instanceof Float64Array)) {
        return Promise.reject(new TypeError("Valid Worldline features are required."));
      }
      // Analysis features are cached and reused by later notes in the same
      // voicebank. Never transfer their backing buffers: postMessage transfer
      // detaches them on this thread. Copy into per-call buffers, then transfer
      // only those temporary buffers to keep the cache valid.
      const owned = features.transferOwnership === true;
      const wholeBuffer = value => value.byteOffset === 0 && value.byteLength === value.buffer.byteLength;
      const direct = owned && wholeBuffer(features.f0) && wholeBuffer(features.spectralEnvelope) && wholeBuffer(features.aperiodicity);
      const f0 = (direct ? features.f0 : new Float64Array(features.f0)).buffer;
      const spectralEnvelope = (direct ? features.spectralEnvelope : new Float64Array(features.spectralEnvelope)).buffer;
      const aperiodicity = (direct ? features.aperiodicity : new Float64Array(features.aperiodicity)).buffer;
      const transferable = {
        frames: features.frames, bins: features.bins, sampleRate: features.sampleRate,
        hopSize: features.hopSize, fftSize: features.fftSize,
        f0, spectralEnvelope, aperiodicity
      };
      const curveNames = ["gender", "tension", "breathiness", "voicing"];
      const supplied = curveNames.map(name => curves[name]);
      const hasAny = supplied.some(value => value !== undefined && value !== null);
      const hasAll = supplied.every(value => value instanceof Float64Array && value.length === features.frames);
      if (hasAny && !hasAll) return Promise.reject(new Error("All four expression curves must match the frame count."));
      const transfer = [f0, spectralEnvelope, aperiodicity];
      if (hasAll) curveNames.forEach((name, i) => {
        const buffer = (direct && wholeBuffer(supplied[i]) ? supplied[i] : new Float64Array(supplied[i])).buffer;
        transferable[name] = buffer;
        transfer.push(buffer);
      });
      return this.request("synthesize", { features: transferable }, transfer);
    }
    terminate(reason = "Worldline worker was terminated.") {
      this.worker.terminate();
      for (const task of this.pending.values()) task.reject(new Error(reason));
      this.pending.clear();
    }
  }
  return { WorldlineWorkerClient };
});
